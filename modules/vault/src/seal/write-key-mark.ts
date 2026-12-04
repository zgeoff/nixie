import type { WriteTransaction } from '@heynixie/log/records';
import type { VaultContext, VaultTables } from '../types';

// Marks a key that the transaction's change replaces, so a stop before its removal leaves the mark
// for the next start
export async function writeKeyMark(
  tx: WriteTransaction,
  context: VaultContext,
  keyID: string,
): Promise<void> {
  await tx
    .$extendTables<VaultTables>()
    .insertInto('vault_key_marks')
    .values({ key_id: keyID, marked_at: context.clock.now() })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
