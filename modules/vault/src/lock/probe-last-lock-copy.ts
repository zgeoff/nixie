import type { Transaction } from 'kysely';
import type { VaultTables } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';

// Whether the credential holds the vault's only live lock copy while an entry that is not forgotten
// is sealed to the lock public key. Without that copy nothing but the recovery code could open such
// an entry again.
export async function probeLastLockCopy(
  tx: Transaction<unknown>,
  credentialID: string,
): Promise<boolean> {
  const copies = await readLiveLockCopies(tx);

  const isOnlyCopy =
    copies.length === 1 && copies.every((copy) => copy.credential_id === credentialID);

  if (!isOnlyCopy) {
    return false;
  }

  const sealed = await tx
    .$extendTables<VaultTables>()
    .selectFrom('vault_entries')
    .select('entry_id')
    .where('entry_key_id', 'is not', null)
    .where('state', '!=', 'forgotten')
    .executeTakeFirst();

  return sealed !== undefined;
}
