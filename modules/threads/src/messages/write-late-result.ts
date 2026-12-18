import type { JsonValue, LateNotice, OutboxReceipt, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { writeDelivery } from './write-delivery.ts';
import type { DeliveryRules } from './write-delivery.ts';

// A result that came after its caller moved on goes to the thread that acted. Once that thread has
// ended it goes to the thread that started it, and so on up, so an answer is never dropped while
// anyone is left to hear it.
export async function writeLateResult(
  tx: WriteTx<ThreadsScope>,
  deliveryRules: DeliveryRules,
  notice: LateNotice,
): Promise<OutboxReceipt> {
  const actedID = notice.cause.find((subject) => subject.type === THREAD_SUBJECT_TYPE)?.id;
  let threadID = actedID ?? null;
  let isHeld = false;

  while (threadID !== null) {
    const thread = await readThreadRow(tx, threadID);

    if (thread === null) {
      return { kind: 'delivered' };
    }

    if (thread.state !== 'ended') {
      const isUnkept = await readIsUnkept(tx, thread, notice);

      isHeld = threadID === actedID && isUnkept;
      break;
    }

    threadID = thread.started_by;
  }

  if (threadID === null) {
    return { kind: 'delivered' };
  }

  const result = notice.result;
  const outcome = result.kind === 'sent' ? `:${result.outcome.kind}` : '';
  const later = notice.later;

  // Put off, back again and put off once more are each news of the same question.
  const turn =
    later === undefined ? '' : `:${String(later.untilMs)}:${later.isBack ? 'back' : 'off'}`;

  const sources = 'sources' in result ? (result.sources ?? []) : [];

  await writeDelivery(tx, deliveryRules, {
    threadID,
    sender: 'threads',
    type: 'threads.lateResult',
    actionID: notice.actionID,
    isHeld,
    delivery: {
      key: `late:${notice.actionID}:${result.kind}${outcome}${turn}`,
      value: {
        key: threadID === actedID ? toStepKey(notice.once, threadID) : null,
        operation: notice.operation,
        result: toPlain(result),
        ...(notice.edits === undefined ? {} : { edits: toPlain(notice.edits) }),
        ...(later === undefined ? {} : { later: toPlain(later) }),
      },
      copies: [{ type: 'kernel.action', id: notice.actionID }, ...sources],
      wake: true,
    },
  });

  return { kind: 'delivered' };
}

// Whether the step that acted never kept that it waits: it was cut off in between, and the same run
// still stands, so it runs again and gets this result from the call itself.
async function readIsUnkept(
  tx: WriteTx<ThreadsScope>,
  thread: ThreadRow,
  notice: LateNotice,
): Promise<boolean> {
  const ownCause = SUBJECT_LIST.parse(JSON.parse(thread.cause));

  const isSameRun =
    thread.run_id === null
      ? notice.cause.length === ownCause.length + 1
      : notice.cause.some(
          (subject) => subject.type === thread.run_type && subject.id === thread.run_id,
        );

  if (!isSameRun || notice.once === null) {
    return false;
  }

  const awaited = await tx.db
    .selectFrom('threads_awaited')
    .select('action_id')
    .where('action_id', '=', notice.actionID)
    .executeTakeFirst();

  return awaited === undefined;
}

// The step's own key, without the thread the service puts before it.
function toStepKey(once: string | null, threadID: string): string | null {
  return once?.startsWith(`${threadID}/`) === true ? once.slice(threadID.length + 1) : null;
}

function toPlain(result: unknown): JsonValue {
  return z.json().parse(structuredClone(result));
}
