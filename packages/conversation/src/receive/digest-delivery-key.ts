// Hashes the key's UTF-16 code units, little-endian, so every distinct string gets its own digest.
// Encoding as UTF-8 first would replace each lone surrogate with U+FFFD and merge distinct keys.
export function digestDeliveryKey(key: string): string {
  const bytes = new DataView(new ArrayBuffer(key.length * 2));

  for (let index = 0; index < key.length; index += 1) {
    // A code point would split one astral character across two writes; the digest needs code units.
    // oxlint-disable-next-line unicorn/prefer-code-point
    bytes.setUint16(index * 2, key.charCodeAt(index), true);
  }

  return new Bun.CryptoHasher('sha256').update(bytes.buffer).digest('hex');
}
