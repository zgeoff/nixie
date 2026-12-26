import { pickField } from '../utils/pick-field.ts';
import type { Question } from './types.ts';

// Whether the rules say that an approval of this question takes no tap. One that doesn't say, such as
// a question about a send, always needs you.
export function isRoutineQuestion(question: Pick<Question, 'reason'>): boolean {
  const reason = question.reason;

  return reason.kind === 'ruling' && pickField(reason.reason.detail, 'answerTakes') === 'none';
}
