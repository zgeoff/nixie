import { match } from 'ts-pattern';
import type { ActionResult, AnswerResult } from '../../types.ts';

// An answer reaches whoever answered and stays in the answer's own record. A private result is shown
// only to the actor who asked for it, so its value is withheld here and only its kind remains.
export function buildSharedAnswerResult(answer: AnswerResult): AnswerResult {
  if (answer.kind === 'answered' || answer.kind === 'not-run') {
    return { ...answer, result: buildSharedResult(answer.result) };
  }

  if (answer.kind === 'closed' && answer.result !== null) {
    return { ...answer, result: buildSharedResult(answer.result) };
  }

  return answer;
}

function buildSharedResult(result: ActionResult): ActionResult {
  if (!('isPrivate' in result) || !result.isPrivate) {
    return result;
  }

  return match(result)
    .returnType<ActionResult>()
    .with({ kind: 'done' }, (done) => ({ ...done, value: null }))
    .with({ kind: 'sent', outcome: { kind: 'done' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, sent: null },
    }))
    .with({ kind: 'sending' }, { kind: 'sent' }, (valueless) => valueless)
    .exhaustive();
}
