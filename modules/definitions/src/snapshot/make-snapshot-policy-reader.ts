import type { Kysely } from 'kysely';
import type { SnapshotPolicyRead } from './read-snapshot-policy';
import { buildEmptyPolicy, readStoredSnapshotPolicy } from './read-snapshot-policy';

interface HeldPolicy {
  readonly snapshotHash: string;
  readonly policy: SnapshotPolicyRead;
}

interface ReaderState {
  held: HeldPolicy | null;
}

// A snapshot's hash covers its whole form, rules included, so a stored snapshot always reads the
// same. Parsing the form was most of the garbage of each tool call's decision, so the last snapshot
// found is kept. A miss is never kept, because the snapshot can be stored later.
export function makeSnapshotPolicyReader(
  db: Kysely<unknown>,
): (snapshotHash: string) => Promise<SnapshotPolicyRead> {
  const state: ReaderState = { held: null };

  return async (snapshotHash) => {
    if (state.held?.snapshotHash === snapshotHash) {
      return state.held.policy;
    }

    const policy = await readStoredSnapshotPolicy(db, snapshotHash);

    if (policy === null) {
      return buildEmptyPolicy();
    }

    state.held = { snapshotHash, policy };

    return policy;
  };
}
