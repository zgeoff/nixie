import type { VaultLockReader } from '@heynixie/api';
import { queueCommitHook } from '@heynixie/log/records';
import { writeKeyReservation } from '../seal/write-key-reservation';
import type { VaultContext } from '../types';
import type { WrapperKeys } from './create-wrapper-keys';
import type { MovedEntry } from './settle-legacy-move';
import { settleLegacyMove } from './settle-legacy-move';
import { writeLegacyMove } from './write-legacy-move';

export type EntryMoves = Pick<
  VaultLockReader,
  'writeKeyReservation' | 'writeMove' | 'settleKeyReservation'
>;

// The moves of entries that approval answers open. No mark can commit inside an answer's
// transaction, so its caller reserves a marked key ID before it and settles it once it is over. The
// move takes the key from that transaction, never the key that waits 2 minutes for an attempt.
export function createEntryMoves(context: VaultContext, wrapperKeys: WrapperKeys): EntryMoves {
  // what each committed move left to destroy, by the key ID that was reserved for it
  const moved = new Map<string, MovedEntry>();

  return {
    writeKeyReservation: () => writeKeyReservation(context),
    writeMove: async (tx, actionID, keyID) => {
      const opened = wrapperKeys.read(tx, actionID);

      if (opened === null) {
        return;
      }

      const wrapperKeyIDs = await writeLegacyMove(tx, context, { ...opened, entryKeyID: keyID });

      if (wrapperKeyIDs !== null) {
        queueCommitHook(tx, () => {
          moved.set(keyID, { entryID: opened.entryID, wrapperKeyIDs });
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
