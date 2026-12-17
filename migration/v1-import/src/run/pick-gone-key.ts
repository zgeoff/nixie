export interface GoneKeys {
  readonly recordKeyIDs: ReadonlySet<string>;
  readonly forgottenKeyIDs: ReadonlySet<string>;
  readonly discardedKeyIDs: ReadonlySet<string>;
}

export interface GoneKey {
  readonly kind: 'missing' | 'discarded' | 'lost' | 'absent';
}

// Why a key v1's keys.db no longer holds is gone: the owner forgot its record, v1 discarded it as
// routine cleanup, it was lost with neither behind it, or no record names it.
export function pickGoneKey(keyID: string, keys: GoneKeys): GoneKey {
  if (keys.forgottenKeyIDs.has(keyID)) {
    return { kind: 'missing' };
  }

  if (keys.discardedKeyIDs.has(keyID)) {
    return { kind: 'discarded' };
  }

  return keys.recordKeyIDs.has(keyID) ? { kind: 'lost' } : { kind: 'absent' };
}
