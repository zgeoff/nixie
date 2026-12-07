import type { LockChallenge } from '@heynixie/api';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { readVaultLock } from './read-vault-lock';
import { readWrappedLockCopies } from './read-wrapped-lock-copies';

// What a challenge on the lock key pair returns and binds, as one state of the vault. A copy loses
// its key store row only after the transaction that replaced or removed it, so the wrapped values
// are read while the write transaction is held. A copy whose row has gone all the same is left out.
export function readLockChallenge(context: VaultContext): Promise<LockChallenge> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const lock = await readVaultLock(tx);

    invariant(lock !== null, 'the vault salt is written before a challenge reads the lock');

    return {
      prfSalt: lock.salt,
      publicKey: lock.publicKey,
      copies: [...(await readWrappedLockCopies(context, tx))],
      recoveryCopy:
        lock.recoveryKeyID === null
          ? null
          : await readSealedValue(context.log, lock.recoveryKeyID, 'recovery_copy'),
      lockKey: lock.lockKey,
      recoveryKeyID: lock.recoveryKeyID,
    };
  });
}
