import type { RecordInput, WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockCopyRemovedCodec } from '../record/vault-lock-copy-removed-codec';
import { vaultLockKeyRemovedCodec } from '../record/vault-lock-key-removed-codec';
import { removeKeyRows } from '../seal/remove-key-rows';
import { writeKeyMark } from '../seal/write-key-mark';
import type { VaultContext, VaultTables } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';
import { writeKeysDestroyed } from './write-keys-destroyed';

// With the vault's last live copy the public key and the recovery copy go too, so the next lock
// makes a new pair and a new recovery code. Run the result once the revoke commits: it removes the
// keys from the key store and writes the record that makes a backup due.
export async function removeLockCopy(
  context: VaultContext,
  tx: WriteTransaction,
  credentialID: string,
): Promise<() => Promise<void>> {
  const copy = await tx
    .$extendTables<VaultTables>()
    .selectFrom('vault_lock_copies')
    .select('key_id')
    .where('credential_id', '=', credentialID)
    .executeTakeFirst();

  if (copy === undefined) {
    return () => Promise.resolve();
  }

  const others = await readLiveLockCopies(tx);

  const isLast = others.every((other) => other.credential_id === credentialID);

  const lock = await readVaultLock(tx);

  const recoveryKeyID = isLast ? (lock?.recoveryKeyID ?? null) : null;
  const definitions = context.definitions();

  const records: RecordInput[] = [
    {
      kind: vaultLockCopyRemovedCodec.kind,
      definitions,
      payload: vaultLockCopyRemovedCodec.encode({ credentialID }),
    },
  ];

  if (isLast && lock !== null && lock.publicKey !== null) {
    records.push({
      kind: vaultLockKeyRemovedCodec.kind,
      definitions,
      payload: vaultLockKeyRemovedCodec.encode({}),
    });
  }

  await writeRecordsInTransaction(tx, context.log, records);

  const keyIDs = recoveryKeyID === null ? [copy.key_id] : [copy.key_id, recoveryKeyID];

  for (const keyID of keyIDs) {
    await writeKeyMark(tx, context, keyID);
  }

  return async () => {
    await removeKeyRows(context, keyIDs);

    await writeKeysDestroyed(
      context,
      { entryID: null, cause: isLast ? 'lock_key_removed' : 'copy_removed' },
      keyIDs,
    );
  };
}
