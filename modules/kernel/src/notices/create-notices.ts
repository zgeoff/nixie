import { describeError } from '../act/describe-error.ts';
import type { KernelContext, KernelParts, KernelWriteTx, Notices } from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { ActionID, LateNotice, Outbox, OutboxReceipt } from '../types.ts';
import { NOTICE_GONE } from './notice-schemas.ts';
import { pickNoticeRetryAt } from './pick-notice-retry-at.ts';
import type { NoticesTables } from './types.ts';

// One pending notice per action. The notice copies nothing of the result: delivery reads the action's
// current result, so the thread hears the latest state and never text a forget erased.
export function createNotices(context: KernelContext, parts: KernelParts): Notices {
  return {
    notifyLate: async (ktx, actionID, afterMs) => {
      const pending = await ktx.db
        .selectFrom('kernel_notices')
        .select('notice_id')
        .where('action_id', '=', actionID)
        .where('state', '=', 'pending')
        .executeTakeFirst();

      if (pending !== undefined) {
        return;
      }

      await ktx.append({
        kind: 'kernel.notice-queued',
        subject: { type: 'kernel.notice', id: ktx.newID() },
        references: [{ role: 'about', target: { type: 'kernel.action', id: actionID } }],
        clear: { actionID, ...(afterMs === undefined ? {} : { dueAtMs: ktx.nowMs + afterMs }) },
      });
    },
    take: async (ktx, actionID) => {
      const pending = await ktx.db
        .selectFrom('kernel_notices')
        .select(['notice_id', 'attempts'])
        .where('action_id', '=', actionID)
        .where('state', '=', 'pending')
        .executeTakeFirst();

      if (pending !== undefined) {
        await ktx.append({
          kind: 'kernel.notice-delivered',
          subject: { type: 'kernel.notice', id: pending.notice_id },
          clear: { attempts: pending.attempts },
        });
      }
    },
    deliverDue: async (ktx, atMs) => {
      const due = await ktx.db
        .selectFrom('kernel_notices')
        .selectAll()
        .where('state', '=', 'pending')
        .where('next_attempt_at_ms', '<=', atMs)
        .orderBy('next_attempt_at_ms')
        .orderBy('notice_id')
        .execute();

      let delivered = 0;

      for (const row of due) {
        const outcome = await deliverNotice(ktx, parts, context.outbox.get(), row);

        if (outcome === 'delivered') {
          delivered += 1;
        }
      }

      return delivered;
    },
    readNextAttemptAtMs: async (ktx) => {
      const next = await ktx.db
        .selectFrom('kernel_notices')
        .select((eb) => eb.fn.min('next_attempt_at_ms').as('atMs'))
        .where('state', '=', 'pending')
        .executeTakeFirst();

      return next?.atMs ?? null;
    },
  };
}

type NoticeRow = NoticesTables['kernel_notices'];

async function deliverNotice(
  ktx: KernelWriteTx,
  parts: KernelParts,
  outbox: Outbox,
  row: NoticeRow,
): Promise<'delivered' | 'waiting' | 'dropped'> {
  const subject = { type: 'kernel.notice', id: row.notice_id } as const;
  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const notice = await readLateNotice(ktx, parts, actionID);

  const attempts = row.attempts + 1;

  if (notice === null) {
    await ktx.append({ kind: 'kernel.notice-dropped', subject, clear: { reason: NOTICE_GONE } });

    return 'dropped';
  }

  const receipt = await sendToReceiver(ktx, outbox, notice);

  if (receipt.kind === 'delivered') {
    await ktx.append({ kind: 'kernel.notice-delivered', subject, clear: { attempts } });

    return 'delivered';
  }

  // The receiver's reason can quote the thread, so it stays sealed, and a forget that erases the
  // action erases each wait with it.
  await ktx.append({
    kind: 'kernel.notice-waiting',
    subject,
    references: [{ role: 'copies', target: { type: 'kernel.action', id: actionID } }],
    clear: { attempts, nextAttemptAtMs: pickNoticeRetryAt(ktx.nowMs, attempts) },
    payload: { reason: receipt.reason },
  });

  return 'waiting';
}

async function readLateNotice(
  ktx: KernelWriteTx,
  parts: KernelParts,
  actionID: ActionID,
): Promise<LateNotice | null> {
  const action = await parts().actions.readAction(ktx, actionID);

  if (action === null) {
    return null;
  }

  const result = await parts().actions.readResult(ktx, actionID);

  const send = await ktx.db
    .selectFrom('kernel_sends')
    .select('send_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  return {
    actionID,
    operation: action.operation,
    cause: action.cause,
    result,
    hasSend: send !== undefined,
  };
}

// A receiver that throws is rolled back to its savepoint and tried again later, like a wait, so one
// broken thread never loses another thread's notice.
async function sendToReceiver(
  ktx: KernelWriteTx,
  outbox: Outbox,
  notice: LateNotice,
): Promise<OutboxReceipt> {
  try {
    return await ktx.tx.withSavepoint(async (inner) => {
      const receipt = await outbox(ktx.wire(inner), notice);

      // Throwing rolls back the savepoint, so a receiver that waits leaves none of its writes.
      if (receipt.kind === 'wait') {
        throw new ReceiverWaitError(receipt.reason);
      }

      return receipt;
    });
  } catch (error) {
    return { kind: 'wait', reason: describeError(error) };
  }
}

class ReceiverWaitError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'ReceiverWaitError';
  }
}
