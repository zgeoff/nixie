import type { VaultContext, VaultTables } from '../types';
import { removeKeyRows } from './remove-key-rows';

// Removes each key that a write marked, and returns their IDs. A mark left at a start belongs to a
// write that stopped or to a key that an update replaced. The marks stay until the record that makes
// a backup due is written. Run it before any write starts.
export async function sweepVaultKeys(context: VaultContext): Promise<readonly string[]> {
  const marks = await context.log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('vault_key_marks')
    .select('key_id')
    .execute();

  const keyIDs = marks.map((mark) => mark.key_id);

  await removeKeyRows(context, keyIDs);

  return keyIDs;
}
