import type { VaultContext, VaultTables } from '../types';
import { removeSealedKeys } from './remove-sealed-keys';

// Removes each key that a write marked, and returns their IDs. A commit clears the marks of the keys
// its entry names in its own transaction, so a mark left at a start belongs to a write that stopped
// or to a key that an update replaced. Run it before any write starts.
export async function sweepVaultKeys(context: VaultContext): Promise<readonly string[]> {
  const marks = await context.log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('vault_key_marks')
    .select('key_id')
    .execute();

  const keyIDs = marks.map((mark) => mark.key_id);

  await removeSealedKeys(context, keyIDs);

  return keyIDs;
}
