import { match } from 'ts-pattern';
import type { FailureReason } from './pick-step.ts';

// What the owner reads in the conversation when a turn fails, with how to get past it.
export function renderTurnFailure(reason: FailureReason): string {
  return match(reason)
    .returnType<string>()
    .with(
      { kind: 'overflow-after-compaction' },
      () =>
        'nixie could not answer: the transcript was still too long for the model after nixie summarised it, so one message or context block is larger than the model can read. Forget the oversized message, or choose a model with a larger context window, then write again.',
    )
    .with(
      { kind: 'unanswered' },
      (unanswered) =>
        `nixie could not answer: the model did not answer ${unanswered.count} requests in a row. Write again to retry.`,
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
