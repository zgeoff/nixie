import { createCipheriv } from 'node:crypto';
import type { LockedValue } from '../../stored/types.ts';

const IV_BYTES = 12;

// Seals a value under its lock's key with AES-256-GCM. The seal binds it to its secret, so it opens as
// no other one.
export function sealLockedValue(key: Uint8Array, boundTo: string, value: string): LockedValue {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(`secret:${boundTo}`));

  const sealed = Buffer.concat([
    iv,
    cipher.update(value, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  return { sealed: sealed.toString('base64url'), boundTo };
}
