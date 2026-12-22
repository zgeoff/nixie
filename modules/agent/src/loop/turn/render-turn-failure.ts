import { match } from 'ts-pattern';
import type { FailureReason } from './pick-step.ts';

export interface FailureFacts {
  // What to say when a memory kill ended the turn's last request, or null when none did.
  readonly memoryKill: string | null;

  // The context window of the thread's model, in tokens.
  readonly contextWindow: number;
}

// What the owner reads in the conversation when a turn fails, with how to get past it.
export function renderTurnFailure(reason: FailureReason, facts: FailureFacts): string {
  return match(reason)
    .returnType<string>()
    .with(
      { kind: 'overflow-after-rebuild' },
      () =>
        `The newest message or tool result is larger than the context window of the model, which is ${String(facts.contextWindow)} tokens. Choose a model with a larger window, or forget the oversized record.`,
    )
    .with(
      { kind: 'unanswered' },
      (unanswered) =>
        `nixie could not answer: ${facts.memoryKill ?? `the model did not answer ${unanswered.count} requests in a row`}. Write again to retry.`,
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
