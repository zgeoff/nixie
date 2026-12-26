const letters = 'abcdefghijklmnopqrstuvwxyz';
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';

// v1 derived the short ID of an item that stored none from its UUID this way, and showed that ID to
// the model, so the import keeps it.
export function buildV1ShortID(uuid: string): string {
  const digest = new Bun.CryptoHasher('sha256').update(uuid).digest();
  let rest = new DataView(digest.buffer, digest.byteOffset + 1, 8).getBigUint64(0);

  let id = letters.charAt((digest[0] ?? 0) % letters.length);

  while (id.length < 10) {
    id += alphabet.charAt(Number(rest % 36n));
    rest /= 36n;
  }

  return id;
}
