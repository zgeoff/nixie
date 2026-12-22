import { match } from 'ts-pattern';
import type { FailureReason } from './pick-step.ts';

// What the owner reads in the conversation when a turn fails, with how to get past it. outOfMemory says
// that a memory kill ended the turn's last request, or is null when none did.
export function renderTurnFailure(reason: FailureReason, outOfMemory: string | null): string {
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
        `nixie could not answer: ${outOfMemory ?? `the model did not answer ${unanswered.count} requests in a row`}. Write again to retry.`,
    )
    .with({ kind: 'model' }, (model) => renderModelFailure(model.error))
    .exhaustive();
}

function renderModelFailure(error: string): string {
  return match(error)
    .returnType<string>()
    .with(
      'auth',
      () =>
        'nixie could not answer: the model provider refused the credential. Check the model key, then write again.',
    )
    .with(
      'billing',
      'quota',
      'account',
      () =>
        'nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account, then write again.',
    )
    .with(
      'model_not_found',
      () =>
        'nixie could not answer: the model provider has no such model. Check the configured model, then write again.',
    )
    .otherwise(
      () =>
        `nixie could not answer: the model provider refused the request (${error}). Write again to retry.`,
    );
}
