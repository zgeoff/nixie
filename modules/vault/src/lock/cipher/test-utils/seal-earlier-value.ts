import { constants, createCipheriv, publicEncrypt } from 'node:crypto';
import type { ImportedLock } from '../../../import/types.ts';

interface SealedEarlier {
  readonly value: string;
  readonly boundTo: string;
  readonly key: string;
}

// Seals a value as version 1 does: under a key of its own, which only the private half of the lock
// opens.
export function sealEarlierValue(lock: ImportedLock, value: string): SealedEarlier {
  const boundTo = '7d3a1c52-0b9e-4f64-8c1d-2e5f90a7b6c4';
  const key = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(`secret:${boundTo}`));
  const sealed = [iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()];

  const publicKey = {
    key: Buffer.from(lock.publicKey, 'base64url'),
    format: 'der',
    type: 'spki',
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
  } as const;

  return {
    value: Buffer.concat(sealed).toString('base64url'),
    boundTo,
    key: publicEncrypt(publicKey, key).toString('base64url'),
  };
}
