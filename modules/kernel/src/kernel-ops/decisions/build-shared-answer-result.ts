import { match } from 'ts-pattern';
import { PRIVATE_REASON } from '../../act/constants.ts';
import type { ActionResult, AnswerResult } from '../../types.ts';

// An answer reaches whoever answered and stays in the answer's own record. A private result is shown
// only to the actor who asked for it, so what it returned and why it failed are withheld here.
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
    .with({ kind: 'sent', outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: PRIVATE_REASON },
    }))
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
      isPrivate: true,
      ...(refused.edits === undefined ? {} : { edits: refused.edits }),
    }))
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: PRIVATE_REASON }))
    .with({ kind: 'sending' }, { kind: 'sent' }, (valueless) => valueless)
    .exhaustive();
}
