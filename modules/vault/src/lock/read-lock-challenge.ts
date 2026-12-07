import type { LockChallenge } from '@heynixie/api';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readVaultLock } from './read-vault-lock';

// What a challenge on the lock key pair returns and binds, as one state of the vault. A copy loses
// its key store row only after the transaction that replaced or removed it, so the wrapped values
// are read while the write transaction is held. A copy whose row has gone all the same is left out.
export function readLockChallenge(context: VaultContext): Promise<LockChallenge> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const lock = await readVaultLock(tx);

    invariant(lock !== null, 'the vault salt is written before a challenge reads the lock');

    const copies: { credentialID: string; wrapped: string }[] = [];

    for (const copy of await readLiveLockCopies(tx)) {
      const wrapped = await readSealedValue(context.log, copy.key_id, 'lock_copy');

      if (wrapped !== null) {
        copies.push({ credentialID: copy.credential_id, wrapped });
      }
    }

    return {
      prfSalt: lock.salt,
      publicKey: lock.publicKey,
      copies,
      recoveryCopy:
        lock.recoveryKeyID === null
          ? null
          : await readSealedValue(context.log, lock.recoveryKeyID, 'recovery_copy'),
      lockKey: lock.lockKey,
      recoveryKeyID: lock.recoveryKeyID,
    };
  });
}
