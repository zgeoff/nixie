import type { AnswerResult } from './types.ts';

// Whether an answer closed its card for this page. After any other one the card still waits, and says
// why.
export function isSettledAnswer(answer: AnswerResult): boolean {
  return answer.kind !== 'stale' && answer.kind !== 'invalid-edit' && answer.kind !== 'not-run';
}
