import type { RetryRule } from '../../types.ts';

export interface KeyWindowFacts {
  readonly retry: RetryRule;

  // every attempt so far was refused, so the service did nothing under the key
  readonly hasOnlyRefusals: boolean;
  readonly firstAttemptAtMs: number | null;
  readonly lastAttemptAtMs: number | null;
  readonly ownerRetryAtMs: number | null;
  readonly nowMs: number;
}

// Checked at the claim, so a retry that a policy question, downtime or the schedule pushed past the
// service's key window is never sent under a key the service no longer matches. The owner's own
// "send it again" since the last attempt lets that one attempt go.
export function isKeyWindowClosed(facts: KeyWindowFacts): boolean {
  if (facts.retry.kind !== 'with-key' || facts.hasOnlyRefusals || facts.firstAttemptAtMs === null) {
    return false;
  }

  const isOwnerRetry =
    facts.ownerRetryAtMs !== null &&
    (facts.lastAttemptAtMs === null || facts.ownerRetryAtMs >= facts.lastAttemptAtMs);

  return !isOwnerRetry && facts.nowMs - facts.firstAttemptAtMs >= facts.retry.windowMs;
}
