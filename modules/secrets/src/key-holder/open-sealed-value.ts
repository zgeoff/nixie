import { createDecipheriv } from 'node:crypto';
import type { SealedValue } from '../stored/types.ts';

const IV_BYTES = 12;
const TAG_BYTES = 16;

// The value that the key opens, or null when the key is not the one that sealed it.
export function openSealedValue(key: Uint8Array, sealed: SealedValue): string | null {
  const bytes = Buffer.from(sealed.text, 'base64url');

  if (bytes.length <= IV_BYTES + TAG_BYTES) {
    return null;
  }

  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES))
      .setAAD(Buffer.from(`secret:${sealed.boundTo}`))
      .setAuthTag(bytes.subarray(-TAG_BYTES));

    const opened = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES)),
      decipher.final(),
    ]);

    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(opened);
  } catch {
    return null;
  }
}
