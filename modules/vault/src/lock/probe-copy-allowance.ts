import type { CopyAllowance } from '@heynixie/api';
import type { VaultContext, VaultRowReader, VaultTables } from '../types';
import { readVaultLock } from './read-vault-lock';
import { readWrappedLockCopies } from './read-wrapped-lock-copies';

// True while the vault's lock public key is the one that the allowing tap's challenge returned, and
// the passkey that tapped is live and holds a lock copy whose wrapped value the key store still
// holds. A copy whose key store row is gone opens nothing, so it allows nothing.
export async function probeCopyAllowance(
  context: VaultContext,
  reader: VaultRowReader,
  allowance: CopyAllowance,
): Promise<boolean> {
  const lock = await readVaultLock(reader);

  if (lock === null || lock.lockKey === null || lock.lockKey !== allowance.boundLockKey) {
    return false;
  }

  const allower = await reader
    .$extendTables<VaultTables>()
    .selectFrom('passkeys')
    .select('credential_id')
    .where('passkey_id', '=', allowance.authorizedBy)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();

  if (allower === undefined) {
    return false;
  }

  const copies = await readWrappedLockCopies(context, reader);

  return copies.some((copy) => copy.credentialID === allower.credential_id);
}
