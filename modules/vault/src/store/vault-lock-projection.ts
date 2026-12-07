import type { Projection } from '@heynixie/log/records';
import { vaultLockKeyRemovedCodec } from '../record/vault-lock-key-removed-codec';
import { vaultLockKeySetCodec } from '../record/vault-lock-key-set-codec';
import { vaultLockSaltMadeCodec } from '../record/vault-lock-salt-made-codec';
import { vaultRecoveryCopyReplacedCodec } from '../record/vault-recovery-copy-replaced-codec';
import type { VaultTables } from '../types';

const lockRowID = 1;
const lockKey = String(lockRowID);

// The one row of the vault's lock key pair. The salt's record makes the row and nothing changes the
// salt afterwards. A first setup fills the public key and names the recovery copy, a new recovery
// code names another, and the removal of the last lock copy empties both.
export const vaultLockProjection: Projection = {
  table: 'vault_lock',
  keyColumn: 'id',
  fold: async (tx, record) => {
    const tables = tx.$extendTables<VaultTables>();

    if (record.kind === vaultLockSaltMadeCodec.kind) {
      const made = vaultLockSaltMadeCodec.decode(record.payload);

      await tables
        .insertInto('vault_lock')
        .values({
          id: lockRowID,
          salt: Uint8Array.fromBase64(made.salt, { alphabet: 'base64url' }),
          public_key: null,
          recovery_key_id: null,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();

      return [lockKey];
    }

    if (record.kind === vaultLockKeySetCodec.kind) {
      const set = vaultLockKeySetCodec.decode(record.payload);

      await tables
        .updateTable('vault_lock')
        .set({
          public_key: Uint8Array.fromBase64(set.publicKey, { alphabet: 'base64url' }),
          recovery_key_id: set.recoveryKeyID,
        })
        .where('id', '=', lockRowID)
        .execute();

      return [lockKey];
    }

    if (record.kind === vaultRecoveryCopyReplacedCodec.kind) {
      const replaced = vaultRecoveryCopyReplacedCodec.decode(record.payload);

      await tables
        .updateTable('vault_lock')
        .set({ recovery_key_id: replaced.recoveryKeyID })
        .where('id', '=', lockRowID)
        .where('public_key', 'is not', null)
        .execute();

      return [lockKey];
    }

    if (record.kind === vaultLockKeyRemovedCodec.kind) {
      await tables
        .updateTable('vault_lock')
        .set({ public_key: null, recovery_key_id: null })
        .where('id', '=', lockRowID)
        .execute();

      return [lockKey];
    }

    return [];
  },
};
