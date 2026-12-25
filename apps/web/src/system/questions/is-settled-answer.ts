import { isBegunStop } from './is-begun-stop.ts';
import type { AnswerResult } from './types.ts';

// Whether an answer closed its card for this page. After any other one the card still waits, and says
// why.
export function isSettledAnswer(answer: AnswerResult): boolean {
  return answer.kind === 'not-run'
    ? isBegunStop(answer.result)
    : answer.kind !== 'stale' && answer.kind !== 'invalid-edit';
}
