import type { ProviderResponse } from '@heynixie/connectors/connector';

// The queue tries again later, once the other payment has an outcome that the repeat check can read
export function refuseRepeatInFlight(): ProviderResponse {
  return {
    kind: 'refused_retryable',
    reason:
      'PAYING: another payment of the same amount to this site is filling now, so this one waits for its outcome',
  };
}
