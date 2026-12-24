import { isUnreadableRecord } from '../act/is-unreadable-record.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, LateNotice } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { readGivenAtMs } from './read-given-at-ms.ts';

export type ClosedQuestion = NonNullable<LateNotice['question']>;

// The question about the action that closed last, and when the user approved the action, or null when
// none has closed. An answer about a send whose end is unknown approves nothing.
export async function readClosed(
  ktx: KernelReadTx,
  context: KernelContext,
  actionID: ActionID,
): Promise<ClosedQuestion | null> {
  const closed = await ktx.db
    .selectFrom('kernel_questions')
    .select(['question_id', 'short_id', 'choice', 'withdrawn_by_json', 'send_id'])
    .where('action_id', '=', actionID)
    .where('closed_at_ms', 'is not', null)
    .orderBy('closed_at_ms', 'desc')
    .orderBy('raised_at_ms', 'desc')
    .execute();

  const [latest] = closed;

  if (latest === undefined) {
    return null;
  }

  const approved = closed.find((row) => row.choice === 'approve');

  const approvedAtMs =
    approved === undefined ? null : await readApprovedAtMs(ktx, context, approved.question_id);

  return {
    shortID: latest.short_id,
    ...(latest.withdrawn_by_json === null || latest.send_id !== null
      ? {}
      : {
          withdrawnBy: QUESTION_SCHEMAS.withdrawnBy.parse(JSON.parse(latest.withdrawn_by_json)),
        }),
    ...(approvedAtMs === null ? {} : { approvedAtMs }),
  };
}

// Null for an answer whose record is damaged, because the time its question closed can be much later.
async function readApprovedAtMs(
  ktx: KernelReadTx,
  context: KernelContext,
  questionID: string,
): Promise<number | null> {
  try {
    return await readGivenAtMs(ktx, context, questionID);
  } catch (error) {
    if (isUnreadableRecord(error)) {
      return null;
    }

    throw error;
  }
}
