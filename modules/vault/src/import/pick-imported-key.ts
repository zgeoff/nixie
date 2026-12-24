import { toPlainBase64url } from '@heynixie/secrets';
import type { OpenableLock, PickedLock } from './pick-imported-lock.ts';

type PickedKey =
  | { readonly kind: 'sealed'; readonly key: string }
  | { readonly kind: 'closed'; readonly why: string };

// The sealed key of a locked secret as nixie keeps it, or why nothing could ever open it here.
export function pickImportedKey(sealed: string | null, lock: PickedLock): PickedKey {
  if (lock.kind === 'closed') {
    return lock;
  }

  if (sealed === null) {
    return { kind: 'closed', why: 'no recovery code opens its lock' };
  }

  const key = toPlainBase64url(sealed);

  return key === null || Buffer.from(key, 'base64url').length !== countKeyBytes(lock)
    ? { kind: 'closed', why: 'what is sealed there can’t be read' }
    : { kind: 'sealed', key };
}

// RSA gives a ciphertext as long as its modulus.
function countKeyBytes(lock: OpenableLock): number {
  return (lock.publicKey.key.asymmetricKeyDetails?.modulusLength ?? 0) / 8;
}
