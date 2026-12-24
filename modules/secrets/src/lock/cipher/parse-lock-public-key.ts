import { createPublicKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { parseBase64url } from '../parse-base64url.ts';
import { buildKeyDigest } from './build-key-digest.ts';

const SHORTEST_MODULUS_BITS = 3072;

export interface LockPublicKey {
  readonly key: KeyObject;
  readonly text: string;
  readonly digest: string;
}

// The public half of a key pair, from its SubjectPublicKeyInfo as base64url, or null for one that
// isn't RSA of 3072 bits or more. Each lock's key is sealed to it, so one that sealed nothing right
// would lose what is locked.
export function parseLockPublicKey(text: string): LockPublicKey | null {
  const bytes = parseBase64url(text);

  if (bytes === null) {
    return null;
  }

  try {
    const key = createPublicKey({ key: Buffer.from(bytes), format: 'der', type: 'spki' });
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;

    return key.asymmetricKeyType === 'rsa' && bits >= SHORTEST_MODULUS_BITS
      ? { key, text, digest: buildKeyDigest(bytes) }
      : null;
  } catch {
    return null;
  }
}
