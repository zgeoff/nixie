import { match } from 'ts-pattern';
import type { ModelWait, RetryWait } from './types.ts';

// Why the turn waits, with the time it tries again when it has one.
export function formatRetryWait(wait: RetryWait): string {
  if ('waitsFor' in wait) {
    return formatModelWait(wait.waitsFor);
  }

  const cause = match(wait.reason)
    .with('overloaded', () => 'the model provider is overloaded')
    .with('rate_limit', () => 'the model provider takes no more requests for now')
    .with('server_error', () => 'the model provider had an error')
    .with('quota', () => 'the model provider’s quota is used up')
    .with('auth', () => 'the model provider refused the credential')
    .with('billing', 'account', () => 'the model provider refused the account')
    .with('model_not_found', () => 'the model provider has no such model')
    .with('invalid_request', 'overflow', () => 'the model provider refused the request')
    .with('sandbox', () => 'the sandbox that reaches the model failed')
    .with('out_of_memory', () => 'the sandbox that reaches the model ran out of memory')
    .with('not_allowed', () => 'nixie may not contact the model')
    .with('unknown', () => 'the model did not answer')
    .exhaustive();

  const time = new Date(wait.nextAtMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  return `nixie failed to answer: ${cause}. It tries again at ${time}, or when you send a message.`;
}

function formatModelWait(waitsFor: ModelWait['waitsFor']): string {
  return match(waitsFor)
    .with(
      { kind: 'sandbox-host' },
      () =>
        'nixie can’t answer yet, because the sandbox host that it reaches the model through isn’t ready. nixie goes on by itself once the host is ready.',
    )
    .with(
      { kind: 'model', requiresNewTurn: true },
      (wait) => `nixie can’t answer yet. ${wait.text}`,
    )
    .with(
      { kind: 'model' },
      { kind: 'place' },
      (wait) => `nixie can’t answer yet. ${wait.text} nixie goes on by itself once that changes.`,
    )
    .exhaustive();
}
