import { constants, publicEncrypt } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

// A lock's key under RSA-OAEP with SHA-256 and no label, which the browser opens with the private
// half.
export function sealLockKey(key: Uint8Array, publicKey: KeyObject): string {
  return publicEncrypt(
    { key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    key,
  ).toString('base64url');
}
