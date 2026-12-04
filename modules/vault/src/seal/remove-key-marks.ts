import type { WriteTransaction } from '@heynixie/log/records';
import type { VaultTables } from '../types';

// Clears the marks of the keys that an entry now names, in the transaction that commits the entry
export async function removeKeyMarks(
  tx: WriteTransaction,
  keyIDs: readonly string[],
): Promise<void> {
  await tx
    .$extendTables<VaultTables>()
    .deleteFrom('vault_key_marks')
    .where('key_id', 'in', keyIDs)
    .execute();
}
