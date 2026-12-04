import { removeRecordKey, withWriteTransaction } from '@heynixie/log/records';
import type { VaultContext, VaultTables } from '../types';

// Deletes each key, then its mark. A stop between the two leaves a mark for a key that is gone,
// which the next start clears.
export async function removeSealedKeys(
  context: VaultContext,
  keyIDs: readonly string[],
): Promise<void> {
  for (const keyID of keyIDs) {
    await removeRecordKey(context.log, keyID);

    await withWriteTransaction(context.log.writer, (tx) =>
      tx
        .$extendTables<VaultTables>()
        .deleteFrom('vault_key_marks')
        .where('key_id', '=', keyID)
        .execute(),
    );
  }
}
