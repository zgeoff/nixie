import type { Kysely } from 'kysely';
import type { SnapshotPolicyRead } from './read-snapshot-policy';
import { buildEmptyPolicy, readStoredSnapshotPolicy } from './read-snapshot-policy';

interface HeldPolicy {
  readonly snapshotHash: string;
  readonly read: Promise<SnapshotPolicyRead | null>;
}

interface ReaderState {
  held: HeldPolicy | null;
}

// A snapshot's hash covers its whole form, rules included, so a stored snapshot always reads the
// same. Parsing the form was most of the garbage of each tool call's decision, so the last snapshot
// read is kept; one not stored yet is read again next time.
export function makeSnapshotPolicyReader(
  db: Kysely<unknown>,
): (snapshotHash: string) => Promise<SnapshotPolicyRead> {
  const state: ReaderState = { held: null };

  return async (snapshotHash) => {
    const held =
      state.held?.snapshotHash === snapshotHash
        ? state.held
        : { snapshotHash, read: readStoredSnapshotPolicy(db, snapshotHash) };

    state.held = held;

    const read = await held.read.catch((error: unknown) => {
      dropHeld(state, held);
      throw error;
    });

    if (read === null) {
      dropHeld(state, held);

      return buildEmptyPolicy();
    }

    return read;
  };
}

function dropHeld(state: ReaderState, held: HeldPolicy): void {
  if (state.held === held) {
    state.held = null;
  }
}
