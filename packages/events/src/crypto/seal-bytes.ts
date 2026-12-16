import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const IV_BYTES = 12;
const TAG_BYTES = 16;

// AES-256-GCM, laid out as IV, tag, then ciphertext. The context is bound as authenticated data,
// so a ciphertext moved to another row or field fails to open.
export function sealBytes(
  key: Uint8Array,
  plain: Uint8Array,
  context: readonly string[],
): Uint8Array {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  cipher.setAAD(Buffer.from(JSON.stringify(context)));

  const body = Buffer.concat([cipher.update(plain), cipher.final()]);

  return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), body]));
}

// Throws when the key, the context or a byte differs from what sealed it.
export function unsealBytes(
  key: Uint8Array,
  sealed: Uint8Array,
  context: readonly string[],
): Uint8Array {
  const bytes = Buffer.from(sealed);
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES));

  decipher.setAAD(Buffer.from(JSON.stringify(context)));
  decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));

  const body = decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES));

  return new Uint8Array(Buffer.concat([body, decipher.final()]));
}
