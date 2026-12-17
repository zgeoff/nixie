import type { DataRefusalCode, Refused } from '../types';

export interface KeyFacts {
  // the key rows that records name and the key store holds
  readonly presentCount: number;

  // of those, the rows the deployment key does not unwrap
  readonly mismatchedCount: number;

  // the keys that records name, that the store lacks, and that no forget or expiry removed
  readonly unaccountedCount: number;
}

export function pickKeyRefusal(facts: KeyFacts): Refused<DataRefusalCode> | null {
  if (facts.presentCount === 0) {
    return {
      kind: 'refused',
      code: 'key-store-empty',
      reason:
        'the key store holds no record key, so nothing shows that the deployment key is right',
    };
  }

  if (facts.mismatchedCount > 0) {
    return {
      kind: 'refused',
      code: 'key-mismatch',
      reason: `the deployment key does not open ${String(facts.mismatchedCount)} stored record keys`,
    };
  }

  if (facts.unaccountedCount > 0) {
    return {
      kind: 'refused',
      code: 'key-rows-missing',
      reason: `${String(facts.unaccountedCount)} record keys are gone with no forget or expiry that removed them`,
    };
  }

  return null;
}
