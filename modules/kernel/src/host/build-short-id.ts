const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export const SHORT_ID_BYTES = 4;

// The subject type's one-letter prefix, then one base-36 character per random byte. Four bytes
// give about 1.7 million IDs per prefix; start's writer redraws one already in use.
export function buildShortID(prefix: string, bytes: Uint8Array): string {
  let id = prefix;

  for (const byte of bytes) {
    id += ALPHABET.charAt(byte % ALPHABET.length);
  }

  return id;
}
