import { match } from 'ts-pattern';
import type { RetryWait } from './types.ts';

// Why the turn waits, with the time it tries again.
export function formatRetryWait(wait: RetryWait): string {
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
    .with('unknown', () => 'the model did not answer')
    .exhaustive();

  const time = new Date(wait.nextAtMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  return `nixie failed to answer: ${cause}. It tries again at ${time}, or when you send a message.`;
}
