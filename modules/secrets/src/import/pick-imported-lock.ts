import { parseLockPublicKey } from '../lock/cipher/parse-lock-public-key.ts';
import type { LockPublicKey } from '../lock/cipher/parse-lock-public-key.ts';
import { lockInputs } from '../lock/lock-inputs.ts';
import { toPlainBase64url } from './to-plain-base64url.ts';
import type { ImportedLock } from './types.ts';

export interface OpenableLock {
  readonly kind: 'openable';
  readonly publicKey: LockPublicKey;
  readonly salt: string;
  readonly recoveryCopy: string;
}

export type PickedLock = OpenableLock | { readonly kind: 'closed'; readonly why: string };

// The lock as nixie keeps it, or why nothing under it could ever be opened here.
export function pickImportedLock(lock: ImportedLock | null): PickedLock {
  if (lock === null || lock.recoveryCopy === null) {
    return { kind: 'closed', why: 'no recovery code opens its lock' };
  }

  const text = toPlainBase64url(lock.publicKey);
  const publicKey = text === null ? null : parseLockPublicKey(text);

  if (publicKey === null) {
    return { kind: 'closed', why: 'the public key of its lock is no RSA key of 3072 bits or more' };
  }

  const salt = toPlainBase64url(lock.salt);
  const copy = toPlainBase64url(lock.recoveryCopy);
  const recoveryCopy = lockInputs.setUp.shape.recoveryCopy.safeParse(copy);

  return salt === null || salt === '' || !recoveryCopy.success
    ? { kind: 'closed', why: 'the recovery copy of its lock can’t be read' }
    : { kind: 'openable', publicKey, salt, recoveryCopy: recoveryCopy.data };
}
