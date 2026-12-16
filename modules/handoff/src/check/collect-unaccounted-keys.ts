import type { ForgetCoverage } from '@heynixie/log/erasure';
import { isForgetCovered } from '@heynixie/log/erasure';

export interface GoneKey {
  readonly sequence: number;
  readonly keyID: string;
  readonly thread: string | null;
}

export interface ErasureCoverage {
  // the sequence of the erasure.started record
  readonly sequence: number;
  readonly coverage: ForgetCoverage;
}

// The records whose key is gone with nothing to account for it. An erasure names the keys that
// exist when it starts, so it accounts only for records older than its start; an expiry accounts
// for the records whose payloads it removed.
export function collectUnaccountedKeys(
  gone: readonly GoneKey[],
  expired: ReadonlySet<number>,
  erasures: readonly ErasureCoverage[],
): readonly GoneKey[] {
  return gone.filter(
    (row) =>
      !expired.has(row.sequence) &&
      !erasures.some(
        (erasure) =>
          erasure.sequence > row.sequence &&
          isForgetCovered(row.keyID, row.thread, erasure.coverage),
      ),
  );
}
