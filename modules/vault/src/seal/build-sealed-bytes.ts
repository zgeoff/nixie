const HEADER_BYTES = 8;
const BLOCK_BYTES = 8;
const MIN_BYTES = 16;

// Packs a value for the key store: its length, then the key ID and the column that it belongs to,
// then the value, padded to the block size that the key store's wrap needs. The key ID and the
// column come back out with the value, so a row copied under another key or column fails to open.
export function buildSealedBytes(
  keyID: string,
  column: string,
  value: string,
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();

  const header = encoder.encode(`${keyID}:${column}`);
  const body = encoder.encode(value);
  const used = HEADER_BYTES + header.length + body.length;
  const size = Math.max(MIN_BYTES, Math.ceil(used / BLOCK_BYTES) * BLOCK_BYTES);

  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, header.length);
  view.setUint32(4, body.length);
  bytes.set(header, HEADER_BYTES);
  bytes.set(body, HEADER_BYTES + header.length);

  return bytes;
}
