import type { OpenableLock, PickedLock } from './pick-imported-lock.ts';
import { toPlainBase64url } from './to-plain-base64url.ts';
import type { SealedByLock } from './types.ts';

interface SealedParts {
  readonly kind: 'sealed';
  readonly value: string;
  readonly boundTo: string;
  readonly key: string;
}

type PickedSealed = SealedParts | { readonly kind: 'closed'; readonly why: string };

// An IV of 12 bytes and a tag of 16, with at least 1 byte between them.
const SHORTEST_SEALED_BYTES = 29;

// A locked secret as nixie keeps it, or why nothing could ever open it here.
export function pickSealedSecret(sealed: SealedByLock, lock: PickedLock): PickedSealed {
  if (lock.kind === 'closed') {
    return lock;
  }

  if (sealed.key === null) {
    return { kind: 'closed', why: 'no recovery code opens its lock' };
  }

  const value = toPlainBase64url(sealed.value);
  const key = toPlainBase64url(sealed.key);

  if (
    value === null ||
    countBytes(value) < SHORTEST_SEALED_BYTES ||
    key === null ||
    countBytes(key) !== countKeyBytes(lock) ||
    sealed.boundTo === ''
  ) {
    return { kind: 'closed', why: 'what is sealed there can’t be read' };
  }

  return { kind: 'sealed', value, boundTo: sealed.boundTo, key };
}

function countBytes(text: string): number {
  return Buffer.from(text, 'base64url').length;
}

// RSA gives a ciphertext as long as its modulus.
function countKeyBytes(lock: OpenableLock): number {
  return (lock.publicKey.key.asymmetricKeyDetails?.modulusLength ?? 0) / 8;
}
