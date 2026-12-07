import { withWriteTransaction } from '@heynixie/log/records';
import type { VaultContext, VaultTables } from '../types';

// Marks a new random key ID in a transaction of its own, and returns the ID. The mark commits before
// any key store row takes the ID, so a stop before a committed entry names the key leaves a mark for
// the next start to find.
export async function writeKeyReservation(context: VaultContext): Promise<string> {
  const keyID = crypto.randomUUID();

  await withWriteTransaction(context.log.writer, (tx) =>
    tx
      .$extendTables<VaultTables>()
      .insertInto('vault_key_marks')
      .values({ key_id: keyID, marked_at: context.clock.now() })
      .execute(),
  );

  return keyID;
}
