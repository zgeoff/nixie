import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEAD_BYTES = IV_BYTES + TAG_BYTES;

// The cipher returns a new buffer for each input, so a large file goes through in pieces into one
// buffer, and only one whole copy is made. The pieces share one cipher, so the layout stays one
// ciphertext under one tag.
const PIECE_BYTES = 1024 * 1024;

// AES-256-GCM, laid out as IV, tag, then ciphertext. The context is bound as authenticated data,
// so a ciphertext moved to another row or field fails to open.
export function sealBytes(
  key: Uint8Array,
  plain: Uint8Array,
  context: readonly string[],
): Uint8Array<ArrayBuffer> {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  cipher.setAAD(Buffer.from(JSON.stringify(context)));

  const sealed = new Uint8Array(HEAD_BYTES + plain.byteLength);

  for (let at = 0; at < plain.byteLength; at += PIECE_BYTES) {
    sealed.set(cipher.update(plain.subarray(at, at + PIECE_BYTES)), HEAD_BYTES + at);
  }

  cipher.final();
  sealed.set(iv, 0);
  sealed.set(cipher.getAuthTag(), IV_BYTES);

  return sealed;
}

// Throws when the key, the context or a byte differs from what sealed it.
export function unsealBytes(
  key: Uint8Array,
  sealed: Uint8Array,
  context: readonly string[],
): Uint8Array<ArrayBuffer> {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, IV_BYTES));

  decipher.setAAD(Buffer.from(JSON.stringify(context)));
  decipher.setAuthTag(sealed.subarray(IV_BYTES, HEAD_BYTES));

  const body = sealed.subarray(HEAD_BYTES);

  const plain = new Uint8Array(body.byteLength);

  for (let at = 0; at < body.byteLength; at += PIECE_BYTES) {
    plain.set(decipher.update(body.subarray(at, at + PIECE_BYTES)), at);
  }

  decipher.final();

  return plain;
}
