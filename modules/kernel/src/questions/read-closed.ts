import { isUnreadableRecord } from '../act/is-unreadable-record.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, LateNotice } from '../types.ts';
import { readGivenAtMs } from './read-given-at-ms.ts';
import type { QuestionRow } from './types.ts';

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
    .select(['question_id', 'short_id', 'choice', 'closed_at_ms'])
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

  return {
    shortID: latest.short_id,
    ...(approved === undefined
      ? {}
      : { approvedAtMs: await readApprovedAtMs(ktx, context, approved) }),
  };
}

// The time the question closed stands in for an answer whose record is damaged, so one such answer
// never holds up the notices beside it.
async function readApprovedAtMs(
  ktx: KernelReadTx,
  context: KernelContext,
  approved: Pick<QuestionRow, 'question_id' | 'closed_at_ms'>,
): Promise<number> {
  try {
    return await readGivenAtMs(ktx, context, approved.question_id);
  } catch (error) {
    if (approved.closed_at_ms !== null && isUnreadableRecord(error)) {
      return approved.closed_at_ms;
    }

    throw error;
  }
}
