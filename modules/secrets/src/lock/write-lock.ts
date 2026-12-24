import invariant from 'tiny-invariant';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRef } from '../stored/types.ts';
import { parseLockPublicKey } from './cipher/parse-lock-public-key.ts';
import { sealLockKey } from './cipher/seal-lock-key.ts';
import { sealLockedValue } from './cipher/seal-locked-value.ts';
import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from './constants.ts';
import { readLockView } from './read-lock-view.ts';
import type { LocksWriteTx, Stored } from './types.ts';

const KEY_BYTES = 32;

export interface OpenSecret {
  readonly ref: SecretRef;
  readonly value: string;
}

// Seals the values under a new key and that key to the public half, so only the private half, which
// nixie never has, opens them again. Each value that nixie could open is forgotten in the same write.
export async function writeLock(
  tx: LocksWriteTx,
  stored: Pick<Stored, 'lock'>,
  secrets: readonly OpenSecret[],
): Promise<string> {
  const view = await readLockView(tx);

  if (view === null) {
    throw new SecretRefusedError('set up locks before you lock a secret');
  }

  if (view.copies.length === 0) {
    throw new SecretRefusedError(
      'no passkey opens your locks now, so give one a copy with the recovery code first',
    );
  }

  const publicKey = parseLockPublicKey(view.publicKey);

  invariant(publicKey !== null, 'nixie keeps only a public key that it can seal to');

  const lock = tx.newSubject(LOCK_SUBJECT_TYPE);
  const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));

  await tx.append({
    kind: LOCK_KINDS.made,
    subject: lock,
    clear: { lockID: lock.id },
    payload: { sealedKey: sealLockKey(key, publicKey.key) },
  });

  for (const secret of secrets) {
    const locked = await stored.lock(
      tx,
      secret.ref,
      lock.id,
      sealLockedValue(key, secret.ref, secret.value),
    );

    if (locked.kind !== 'applied') {
      throw new SecretRefusedError('that secret is gone', { why: 'missing' });
    }
  }

  key.fill(0);

  return lock.id;
}
