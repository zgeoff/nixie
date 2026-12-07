import type { Projection } from '@heynixie/log/records';
import { vaultLockCopyAddedCodec } from '../record/vault-lock-copy-added-codec';
import { vaultLockCopyRemovedCodec } from '../record/vault-lock-copy-removed-codec';
import { vaultLockCopyReplacedCodec } from '../record/vault-lock-copy-replaced-codec';
import type { VaultTables } from '../types';

// One row per passkey that holds a copy of the lock private key, which names the key store row of
// the wrapped bytes
export const vaultLockCopiesProjection: Projection = {
  table: 'vault_lock_copies',
  keyColumn: 'credential_id',
  fold: async (tx, record) => {
    const tables = tx.$extendTables<VaultTables>();

    if (
      record.kind === vaultLockCopyAddedCodec.kind ||
      record.kind === vaultLockCopyReplacedCodec.kind
    ) {
      const copy =
        record.kind === vaultLockCopyAddedCodec.kind
          ? vaultLockCopyAddedCodec.decode(record.payload)
          : vaultLockCopyReplacedCodec.decode(record.payload);

      await tables
        .insertInto('vault_lock_copies')
        .values({ credential_id: copy.credentialID, key_id: copy.keyID })
        .onConflict((conflict) =>
          conflict.column('credential_id').doUpdateSet({ key_id: copy.keyID }),
        )
        .execute();

      return [copy.credentialID];
    }

    if (record.kind === vaultLockCopyRemovedCodec.kind) {
      const removed = vaultLockCopyRemovedCodec.decode(record.payload);

      await tables
        .deleteFrom('vault_lock_copies')
        .where('credential_id', '=', removed.credentialID)
        .execute();

      return [removed.credentialID];
    }

    return [];
  },
};
