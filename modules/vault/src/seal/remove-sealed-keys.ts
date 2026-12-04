import { withWriteTransaction } from '@heynixie/log/records';
import type { VaultContext, VaultTables } from '../types';
import { removeKeyRows } from './remove-key-rows';

// Deletes each key, then its mark. A stop between the two leaves a mark for a key that is gone,
// which the next start clears.
export async function removeSealedKeys(
  context: VaultContext,
  keyIDs: readonly string[],
): Promise<void> {
  await removeKeyRows(context, keyIDs);

  for (const keyID of keyIDs) {
    await withWriteTransaction(context.log.writer, (tx) =>
      tx
        .$extendTables<VaultTables>()
        .deleteFrom('vault_key_marks')
        .where('key_id', '=', keyID)
        .execute(),
    );
  }
}
