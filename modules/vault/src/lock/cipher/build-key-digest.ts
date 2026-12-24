import { createHash } from 'node:crypto';

// SHA-256 of bytes, as the browser writes it too.
export function buildKeyDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64url');
}
