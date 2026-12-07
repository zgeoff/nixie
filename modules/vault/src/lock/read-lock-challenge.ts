import type { LockChallenge } from '@heynixie/api';
import type { WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { vaultLockSaltMadeCodec } from '../record/vault-lock-salt-made-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';

// What a challenge on the lock key pair returns and binds, from one transaction, so the public key,
// the copies and the bound values belong to one state of the vault. The first call makes the vault
// salt, which nothing changes afterwards. A copy whose key store row has gone since is left out.
export async function readLockChallenge(context: VaultContext): Promise<LockChallenge> {
  const state = await withWriteTransaction(context.log.writer, async (tx) => {
    const held = await readVaultLock(tx);

    const made = held === null ? await writeVaultSalt(context, tx) : null;
    const lock = held ?? made;

    invariant(lock !== null, 'the vault lock is held or was just made');

    return { lock, copies: await readLiveLockCopies(tx) };
  });

  const copies: { credentialID: string; wrapped: string }[] = [];

  for (const copy of state.copies) {
    const wrapped = await readSealedValue(context.log, copy.key_id, 'lock_copy');

    if (wrapped !== null) {
      copies.push({ credentialID: copy.credential_id, wrapped });
    }
  }

  return {
    prfSalt: state.lock.salt,
    publicKey: state.lock.publicKey,
    copies,
    recoveryCopy:
      state.lock.recoveryKeyID === null
        ? null
        : await readSealedValue(context.log, state.lock.recoveryKeyID, 'recovery_copy'),
    lockKey: state.lock.lockKey,
    recoveryKeyID: state.lock.recoveryKeyID,
  };
}

const saltBytes = 32;

async function writeVaultSalt(context: VaultContext, tx: WriteTransaction) {
  const salt = crypto
    .getRandomValues(new Uint8Array(saltBytes))
    .toBase64({ alphabet: 'base64url', omitPadding: true });

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: vaultLockSaltMadeCodec.kind,
      definitions: context.definitions(),
      payload: vaultLockSaltMadeCodec.encode({ salt }),
    },
  ]);

  const lock = await readVaultLock(tx);

  invariant(lock !== null, 'the vault salt record made no row');

  return lock;
}
