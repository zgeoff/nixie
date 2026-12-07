import { removeKeyReservation } from '../seal/remove-key-reservation';
import { removeKeyRows } from '../seal/remove-key-rows';
import type { VaultContext } from '../types';
import { writeKeysDestroyed } from './write-keys-destroyed';

export interface MovedEntry {
  readonly entryID: string;

  // the key store IDs of the wrappers that the committed move marked
  readonly wrapperKeyIDs: readonly string[];
}

// Finishes a move once its transaction is over. A move that committed leaves the wrappers' keys to
// destroy, with the record that makes a backup due. One that did not, given as null, leaves the
// reserved key to remove. A stop before either leaves the marks for the next start.
export async function settleLegacyMove(
  context: VaultContext,
  entryKeyID: string,
  moved: MovedEntry | null,
): Promise<void> {
  if (moved === null) {
    await removeKeyReservation(context, entryKeyID);

    return;
  }

  await removeKeyRows(context, moved.wrapperKeyIDs);

  await writeKeysDestroyed(
    context,
    { entryID: moved.entryID, cause: 'copy_removed' },
    moved.wrapperKeyIDs,
  );
}
