import { removeRecordKey } from '@heynixie/log/records';
import type { VaultContext } from '../types';

// Deletes each key from the key store and leaves its mark, for a caller that clears the marks in the
// transaction of the record that says the keys are gone
export async function removeKeyRows(
  context: VaultContext,
  keyIDs: readonly string[],
): Promise<void> {
  for (const keyID of keyIDs) {
    await removeRecordKey(context.log, keyID);
  }
}
