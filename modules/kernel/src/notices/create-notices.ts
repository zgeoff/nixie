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
        const outcome = await deliverNotice(ktx, parts, context.outbox, row);

        // The asker just heard that the question was put off, so it hears again when it is back.
        if (outcome.backAtMs !== null) {
          await ktx.append({
            kind: 'kernel.notice-queued',
            subject: { type: 'kernel.notice', id: ktx.newID() },
            references: [{ role: 'about', target: { type: 'kernel.action', id: row.action_id } }],
            clear: { actionID: row.action_id, dueAtMs: outcome.backAtMs },
          });
        }

        if (outcome.kind === 'delivered') {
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

interface NoticeOutcome {
  readonly kind: 'delivered' | 'waiting' | 'dropped';

  // When a question that was put off comes back, so its asker hears again; null for anything else.
  readonly backAtMs: number | null;
}

async function deliverNotice(
  ktx: KernelWriteTx,
  parts: KernelParts,
  outbox: Outbox,
  row: NoticeRow,
): Promise<NoticeOutcome> {
  const subject = { type: 'kernel.notice', id: row.notice_id } as const;
  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const notice = await readLateNotice(ktx, parts, actionID);

  const attempts = row.attempts + 1;

  if (notice === null) {
    await ktx.append({ kind: 'kernel.notice-dropped', subject, clear: { reason: NOTICE_GONE } });

    return { kind: 'dropped', backAtMs: null };
  }

  const receipt = await sendToReceiver(ktx, outbox, notice);

  if (receipt.kind === 'delivered') {
    await ktx.append({ kind: 'kernel.notice-delivered', subject, clear: { attempts } });

    const later = notice.later;

    return {
      kind: 'delivered',
      backAtMs: later === undefined || later.isBack ? null : later.untilMs,
    };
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

  return { kind: 'waiting', backAtMs: null };
}

async function readLateNotice(
  ktx: KernelWriteTx,
  parts: KernelParts,
  actionID: ActionID,
): Promise<LateNotice | null> {
  const action = await parts().actions.readActionFacts(ktx, actionID);

  if (action === null) {
    return null;
  }

  const recorded = await parts().actions.readResult(ktx, actionID);

  // What holds a send changes at any moment, so the notice says what does now.
  const heldBy =
    recorded?.kind === 'sending' ? await parts().sends.readHeldBy(ktx, recorded.sendID) : [];

  const result =
    recorded?.kind === 'sending' && heldBy.length > 0 ? { ...recorded, heldBy } : recorded;

  const question = await parts().questions.readClosed(ktx, actionID);

  const later = result?.kind === 'asked' ? await parts().questions.readLater(ktx, actionID) : null;

  return {
    actionID,
    operation: action.operation,
    once: action.once,
    cause: action.cause,
    result,
    ...(question === null ? {} : { question }),
    ...(later === null ? {} : { later: { ...later, isBack: later.untilMs <= ktx.nowMs } }),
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
