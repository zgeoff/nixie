import type { LockChallenge } from '@heynixie/api';
import { withWriteTransaction } from '@heynixie/log/records';
import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { readVaultLock } from './read-vault-lock';
import { readWrappedLockCopies } from './read-wrapped-lock-copies';

// What a challenge on the lock key pair returns and binds, as one state of the vault, or null before
// the vault has a salt. A copy loses its key store row only after the transaction that replaced or
// removed it, so the wrapped values are read while the write transaction is held.
export function readLockChallenge(context: VaultContext): Promise<LockChallenge | null> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const lock = await readVaultLock(tx);

    if (lock === null) {
      return null;
    }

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
