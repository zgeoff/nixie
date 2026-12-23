import { parseStored } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { readSubjectEvents } from '../act/read-subject-events.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// When the user answered. An approval that was held closes its question only once its work goes on,
// so the question's own time can be much later than the user's.
export async function readGivenAtMs(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log'>,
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
