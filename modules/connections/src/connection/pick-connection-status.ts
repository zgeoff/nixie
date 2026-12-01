export type ListedStatus =
  | 'active'
  | 'failing'
  | 'needs_consent'
  | 'expiring'
  | 'disconnected'
  | 'forgotten';

export interface StatusFacts {
  readonly binding: string;
  readonly status: string;

  // whether the user turned the connection off
  readonly isOff: boolean;

  // the grant's end, for a grant of limited time
  readonly refreshExpiresAtMs: number | null;
  readonly nowMs: number;
}

export const expiringWindowMs = 3 * 24 * 60 * 60 * 1000;

// A forgotten connection is never `disconnected`, because a forget in progress is never named. When
// two of needs_consent, failing and expiring hold, the first wins.
export function pickConnectionStatus(facts: StatusFacts): ListedStatus {
  if (facts.binding !== 'enabled' || facts.status === 'forgotten') {
    return 'forgotten';
  }

  if (facts.isOff) {
    return 'disconnected';
  }

  const endsAtMs = facts.refreshExpiresAtMs;

  if (facts.status === 'needs_consent' || (endsAtMs !== null && endsAtMs <= facts.nowMs)) {
    return 'needs_consent';
  }

  if (facts.status === 'failing') {
    return 'failing';
  }

  return endsAtMs !== null && endsAtMs - facts.nowMs <= expiringWindowMs ? 'expiring' : 'active';
}
