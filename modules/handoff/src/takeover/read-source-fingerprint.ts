import type { Refused, SourceFingerprint } from '../types';
import { claimLockOrNull } from '../utils/claim-lock-or-null';
import { withIOFailure } from '../utils/with-io-failure';
import { readSourceDigests } from './read-source-digests';
import { readSourceRefusal } from './read-source-refusal';

export type FingerprintRead =
  | { readonly kind: 'read'; readonly fingerprint: SourceFingerprint }
  | Refused<
      | 'files-missing'
      | 'io-failed'
      | 'source-incomplete'
      | 'source-not-stopped'
      | 'source-restoring'
      | 'source-running'
    >;

// The fingerprint the operator takes from the final stopped v1 folder, on its own host, and later
// hands to the takeover. The takeover compares it with the folder it copies and never derives it
// from that folder.
export function readSourceFingerprint(sourceDir: string): Promise<FingerprintRead> {
  return withIOFailure(async (): Promise<FingerprintRead> => {
    const lock = claimLockOrNull(sourceDir);

    if (lock === null) {
      return {
        kind: 'refused',
        code: 'source-running',
        reason: `another process holds v1's writer lock on ${sourceDir}; stop v1 first`,
      };
    }

    try {
      const refusal = await readSourceRefusal(sourceDir);

      if (refusal !== null) {
        return refusal;
      }

      const fingerprint = await readSourceDigests(sourceDir);

      return { kind: 'read', fingerprint };
    } finally {
      lock.release();
    }
  });
}
