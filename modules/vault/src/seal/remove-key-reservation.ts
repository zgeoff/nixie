import type { VaultContext, VaultTables } from '../types';
import { removeSealedKeys } from './remove-sealed-keys';

// Removes a reserved key that no committed entry names: its key store row, when a write that rolled
// back left one, and its mark. The transaction that names a key clears its mark, so a key with no
// mark stays.
export async function removeKeyReservation(context: VaultContext, keyID: string): Promise<void> {
  const mark = await context.log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('vault_key_marks')
    .select('key_id')
    .where('key_id', '=', keyID)
    .executeTakeFirst();

  if (mark !== undefined) {
    await removeSealedKeys(context, [keyID]);
  }
}
