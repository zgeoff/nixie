import type { RenewalRetry } from './collect-sign-in-renewals.ts';

// The pause after a renewal that failed, as v1 gave it: 30 seconds, doubling up to 5 minutes.
export const RETRY_FIRST_MS = 30_000;
const RETRY_MOST_MS = 5 * 60_000;

export function buildRetry(previous: RenewalRetry | undefined, nowMs: number): RenewalRetry {
  const failures = (previous?.failures ?? 0) + 1;

  return {
    failures,
    retryAtMs: nowMs + Math.min(RETRY_FIRST_MS * 2 ** (failures - 1), RETRY_MOST_MS),
  };
}
