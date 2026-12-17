export interface ExpiryDraft {
  readonly operationAtMs: number | null;
  readonly policyAtMs: number | null;
}

export interface Expiry {
  readonly atMs: number;
  readonly source: 'operation' | 'policy';
}

// The earlier of the two sources wins; on a tie the operation's own deadline is named.
export function pickExpiry(draft: ExpiryDraft): Expiry | null {
  if (draft.operationAtMs === null) {
    return draft.policyAtMs === null ? null : { atMs: draft.policyAtMs, source: 'policy' };
  }

  if (draft.policyAtMs === null || draft.operationAtMs <= draft.policyAtMs) {
    return { atMs: draft.operationAtMs, source: 'operation' };
  }

  return { atMs: draft.policyAtMs, source: 'policy' };
}
