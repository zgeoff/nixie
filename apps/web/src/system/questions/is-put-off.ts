import type { Question } from './types.ts';

// Whether you put the question off and its time to return is still ahead. No event marks the return,
// so only the clock says it.
export function isPutOff(question: Pick<Question, 'laterUntilMs'>, nowMs: number): boolean {
  return question.laterUntilMs !== null && question.laterUntilMs > nowMs;
}
