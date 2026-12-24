import { createCipheriv } from 'node:crypto';
import { SecretRefusedError } from '../../secret-refused-error.ts';
import type { LockedValue } from '../../stored/types.ts';

const IV_BYTES = 12;

// Seals a value under its lock's key with AES-256-GCM. The seal binds it to its secret, so it opens as
// no other one.
export function sealLockedValue(key: Uint8Array, boundTo: string, value: string): LockedValue {
  if (value === '') {
    throw new SecretRefusedError('a secret value is never empty');
  }

  // Half a character has no bytes of its own, so it would open as another one.
  if (!value.isWellFormed()) {
    throw new SecretRefusedError('that value holds a broken character, so it can’t be locked');
  }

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
