import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext, VaultRowReader } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';

export interface WrappedLockCopy {
  readonly credentialID: string;

  // the lock private key as the web client wrapped it for the passkey
  readonly wrapped: string;
}

// The lock copy of each live passkey whose wrapped value the key store still holds. A copy whose key
// store row is gone opens nothing, such as after a restore of older data beside a newer key store.
export async function readWrappedLockCopies(
  context: VaultContext,
  reader: VaultRowReader,
): Promise<readonly WrappedLockCopy[]> {
  const copies: WrappedLockCopy[] = [];

  for (const copy of await readLiveLockCopies(reader)) {
    const wrapped = await readSealedValue(context.log, copy.key_id, 'lock_copy');

    if (wrapped !== null) {
      copies.push({ credentialID: copy.credential_id, wrapped });
    }
  }

  return copies;
}
