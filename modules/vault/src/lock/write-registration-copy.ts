import type { RegistrationCopy } from '@heynixie/api';
import type { WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockCopyAddedCodec } from '../record/vault-lock-copy-added-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import type { VaultContext, VaultTables } from '../types';
import { readLockCopyHolders } from './read-lock-copy-holders';
import { readVaultLock } from './read-vault-lock';

// Names a new passkey's lock copy in the transaction that registers it, and returns whether it did.
// It names one only for the lock key pair that the allowing tap's challenge returned, while the
// passkey that allowed the registration is live and holds a copy. A false leaves the key marked.
export async function writeRegistrationCopy(
  context: VaultContext,
  tx: WriteTransaction,
  request: RegistrationCopy,
): Promise<boolean> {
  const lock = await readVaultLock(tx);

  if (lock === null || lock.lockKey === null || lock.lockKey !== request.boundLockKey) {
    return false;
  }

  const allower = await tx
    .$extendTables<VaultTables>()
    .selectFrom('vault_lock_copies')
    .innerJoin('passkeys', 'passkeys.credential_id', 'vault_lock_copies.credential_id')
    .select('passkeys.passkey_id')
    .where('passkeys.passkey_id', '=', request.authorizedBy)
    .where('passkeys.revoked_at', 'is', null)
    .executeTakeFirst();

  if (allower === undefined) {
    return false;
  }

  const holders = await readLockCopyHolders(tx);

  if (holders.has(request.credentialID)) {
    return false;
  }

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: vaultLockCopyAddedCodec.kind,
      definitions: context.definitions(),
      payload: vaultLockCopyAddedCodec.encode({
        credentialID: request.credentialID,
        keyID: request.keyID,
      }),
    },
  ]);

  await removeKeyMarks(tx, [request.keyID]);

  return true;
}
