import { match } from 'ts-pattern';
import type { FailureReason } from './pick-step.ts';

export interface TurnFailureFacts {
  // Says that a memory kill ended the turn's last request, or is null when none did.
  readonly outOfMemory: string | null;

  // Whether the reader can retry by writing to the thread again, which the text then says.
  readonly canWriteAgain: boolean;
}

// What the reader of a thread is told when a turn fails, with how to get past it.
export function renderTurnFailure(reason: FailureReason, facts: TurnFailureFacts): string {
  const retry = facts.canWriteAgain ? ' Write again to retry.' : '';

  return match(reason)
    .returnType<string>()
    .with(
      { kind: 'overflow-after-rebuild' },
      (refused) =>
        `The newest message or tool result is larger than the model's context window, which is ${String(refused.contextWindow)} tokens. Choose a model with a larger window, or forget the oversized record.`,
    )
    .with(
      { kind: 'unanswered' },
      (unanswered) =>
        `nixie could not answer: ${facts.outOfMemory ?? `the model did not answer ${unanswered.count} requests in a row`}.${retry}`,
    )
    .with({ kind: 'model' }, (model) => renderModelFailure(model.error, facts.canWriteAgain))
    .exhaustive();
}

function renderModelFailure(error: string, canWriteAgain: boolean): string {
  const retry = canWriteAgain ? ' Write again to retry.' : '';
  const afterFix = canWriteAgain ? ', then write again' : '';

  return match(error)
    .returnType<string>()
    .with(
      'auth',
      () =>
        `nixie could not answer: the model provider refused the credential. Check the model key${afterFix}.`,
    )
    .with(
      'billing',
      'quota',
      'account',
      () =>
        `nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account${afterFix}.`,
    )
    .with(
      'model_not_found',
      () =>
        `nixie could not answer: the model provider has no such model. Check the configured model${afterFix}.`,
    )
    .with(
      'not_allowed',
      () =>
        `nixie could not answer: it may not contact the model. Check the model's address and what nixie's network settings allow${afterFix}.`,
    )
    .otherwise(
      () => `nixie could not answer: the model provider refused the request (${error}).${retry}`,
    );
}
