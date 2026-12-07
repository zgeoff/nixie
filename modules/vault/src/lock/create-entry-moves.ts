import type { VaultLockReader } from '@heynixie/api';
import { queueCommitHook } from '@heynixie/log/records';
import { writeKeyReservation } from '../seal/write-key-reservation';
import type { VaultContext } from '../types';
import type { HeldTaps } from './create-held-taps';
import type { MovedEntry } from './settle-legacy-move';
import { settleLegacyMove } from './settle-legacy-move';
import { writeLegacyMove } from './write-legacy-move';

export type EntryMoves = Pick<
  VaultLockReader,
  'writeKeyReservation' | 'writeMove' | 'settleKeyReservation'
>;

// The moves of entries that approval answers open. An answer opens the entry's key inside its own
// transaction, where no mark can commit first, so its caller reserves a marked key ID before the
// transaction, the move takes it inside, and the caller settles it once the transaction is over.
export function createEntryMoves(context: VaultContext, heldTaps: HeldTaps): EntryMoves {
  // what each committed move left to destroy, by the key ID that was reserved for it
  const moved = new Map<string, MovedEntry>();

  return {
    writeKeyReservation: () => writeKeyReservation(context),
    writeMove: async (tx, actionID, keyID) => {
      const tap = heldTaps.read(actionID);

      if (tap?.openedBy === undefined) {
        return;
      }

      const wrapperKeyIDs = await writeLegacyMove(tx, context, {
        entryID: tap.entryID,
        credentialID: tap.openedBy,
        key: tap.key,
        entryKeyID: keyID,
      });

      if (wrapperKeyIDs !== null) {
        queueCommitHook(tx, () => {
          moved.set(keyID, { entryID: tap.entryID, wrapperKeyIDs });
        });
      }
    },
    settleKeyReservation: async (keyID) => {
      const done = moved.get(keyID) ?? null;

      moved.delete(keyID);

      await settleLegacyMove(context, keyID, done);
    },
  };
}
