import type { ActionResult, JsonValue, LateNotice, OutboxReceipt, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE, THREADS_SERVICE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { writeDelivery } from './write-delivery.ts';
import type { DeliveryFacts } from './write-delivery.ts';

// A result that came after its caller moved on goes to the thread that acted. Once that thread has
// ended it goes to the thread that started it, and so on up, so an answer is never dropped while
// anyone is left to hear it.
export async function writeLateResult(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  notice: LateNotice,
): Promise<OutboxReceipt> {
  const actedID = notice.cause.find((subject) => subject.type === THREAD_SUBJECT_TYPE)?.id ?? null;
  const stepKey = actedID === null ? null : toStepKey(notice.once, actedID);
  let threadID = actedID;

  while (threadID !== null) {
    const thread = await readThreadRow(tx, threadID);

    if (thread === null) {
      return { kind: 'delivered' };
    }

    if (thread.state !== 'ended') {
      break;
    }

    threadID = thread.started_by;
  }

  if (threadID === null) {
    return { kind: 'delivered' };
  }

  const isActed = threadID === actedID;
  const isHeld = isActed && stepKey !== null && !(await readIsAwaited(tx, notice));
  const result = notice.result;
  const outcome = result.kind === 'sent' ? `:${result.outcome.kind}` : '';
  const later = notice.later;
  const question = notice.question;

  // Put off, back again and put off once more are each news of the same question.
  const turn =
    later === undefined ? '' : `:${String(later.untilMs)}:${later.isBack ? 'back' : 'off'}`;

  const sources = 'sources' in result ? (result.sources ?? []) : [];

  const delivered = await writeDelivery(tx, facts, {
    threadID,
    sender: THREADS_SERVICE,
    type: 'threads.lateResult',
    actionID: notice.actionID,
    isHeld,
    delivery: {
      key: `late:${notice.actionID}:${result.kind}${outcome}${turn}`,
      value: {
        key: isActed ? stepKey : null,
        operation: notice.operation,
        result: toPlain(toSharedResult(result)),
        ...(question === undefined ? {} : { question: toPlain(question) }),
        ...(later === undefined ? {} : { later: toPlain(later) }),
      },
      copies: [{ type: 'kernel.action', id: notice.actionID }, ...sources],
      wake: true,
    },
  });

  if (delivered.kind === 'accepted' && actedID !== null && !isActed) {
    await writeResultFiles(tx, facts, notice, {
      from: actedID,
      to: threadID,
      messageID: delivered.messageID,
    });
  }

  return { kind: 'delivered' };
}

// The step's own key, without the thread the service puts before it.
function toStepKey(once: string | null, threadID: string): string | null {
  return once?.startsWith(`${threadID}/`) === true ? once.slice(threadID.length + 1) : null;
}

// Whether a step kept that it waits for this answer. One that didn't was cut off in between, so it
// runs again and gets this result from the call itself.
async function readIsAwaited(tx: WriteTx<ThreadsScope>, notice: LateNotice): Promise<boolean> {
  const awaited = await tx.db
    .selectFrom('threads_awaited')
    .select('action_id')
    .where('action_id', '=', notice.actionID)
    .executeTakeFirst();

  return awaited !== undefined;
}

function toPlain(value: unknown): JsonValue {
  return z.json().parse(structuredClone(value));
}

const PRIVATE_REASON = 'The reason is private.';

// The result as the message keeps it, without what a private one returned or why it failed.
function toSharedResult(result: ActionResult): ActionResult {
  return match(result)
    .returnType<ActionResult>()
    .with({ kind: 'done', isPrivate: true }, (done) => ({ ...done, value: null }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'done' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, sent: null },
    }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: PRIVATE_REASON },
    }))
    .with({ kind: 'refused', isPrivate: true }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
      isPrivate: true,
    }))
    .with({ kind: 'failed', isPrivate: true }, (failed) => ({ ...failed, reason: PRIVATE_REASON }))
    .otherwise(() => result);
}

interface ResultHandover {
  // The thread that acted, which can open what its action made.
  readonly from: string;
  readonly to: string;
  readonly messageID: string;
}

// Opens the files of a done result to the thread that hears it in place of the one that acted. A
// file that has gone is left out, so the message arrives all the same.
async function writeResultFiles(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  notice: LateNotice,
  handover: ResultHandover,
): Promise<void> {
  const result = notice.result;

  if (result.kind !== 'done' || result.isPrivate === true) {
    return;
  }

  const schema = facts.findOutputSchema(notice.operation);

  if (schema === null) {
    return;
  }

  await facts.giveFiles(tx.wired, {
    schema,
    value: result.value,
    threadID: handover.to,
    message: { type: MESSAGE_SUBJECT_TYPE, id: handover.messageID },
    from: { kind: 'thread', threadID: handover.from },
    isPartial: true,
  });
}
