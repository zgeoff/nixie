import { parseStored } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { readSubjectEvents } from '../act/read-subject-events.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, LateNotice } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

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
    .select(['question_id', 'short_id', 'choice'])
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
      : { approvedAtMs: await readGivenAtMs(ktx, context, approved.question_id) }),
  };
}

// An approval that was held closes its question only once its work goes on, so the question's own time
// can be much later than the user's.
async function readGivenAtMs(
  ktx: KernelReadTx,
  context: KernelContext,
  questionID: string,
): Promise<number> {
  const events = await readSubjectEvents(context.log, ktx.tx, {
    type: 'kernel.question',
    id: questionID,
  });

  const answered = events.find((event) => event.kind === 'kernel.question-answered');

  invariant(answered !== undefined, 'the log keeps the answer that closed a question');

  return (
    parseStored(answered.kind, QUESTION_SCHEMAS.answeredClear, answered.clear).givenAtMs ??
    answered.atMs
  );
}
