import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRef } from '../stored/types.ts';
import { openLockedValue } from './cipher/open-locked-value.ts';
import type { LocksWriteTx, Stored } from './types.ts';
import { writeIdleLockEnd } from './write-idle-lock-end.ts';

export interface Unlocking {
  readonly lockID: string;
  readonly key: Uint8Array;
}

// Opens every secret of a lock with its key and forgets the lock. Returns the secrets.
export async function writeUnlock(
  tx: LocksWriteTx,
  stored: Pick<Stored, 'listLocked' | 'unlock'>,
  unlocking: Unlocking,
): Promise<readonly SecretRef[]> {
  const secrets = await stored.listLocked(tx, { lockID: unlocking.lockID });

  for (const secret of secrets) {
    const value = secret.locked === null ? null : openLockedValue(unlocking.key, secret.locked);

    if (value === null) {
      throw new SecretRefusedError('the key of your passkey does not open this lock');
    }

    await stored.unlock(tx, secret.ref, value);
  }

  await writeIdleLockEnd(tx, unlocking.lockID);

  return secrets.map((secret) => secret.ref);
}
