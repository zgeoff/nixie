const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const codeBytes = 32;

// The 32 bytes of a recovery code typed as base32 text, with or without spaces and in either case.
// Null for text that does not decode to exactly 32 bytes.
export function parseRecoveryCode(text: string): Uint8Array<ArrayBuffer> | null {
  const letters = text.replaceAll(/\s/gu, '').toUpperCase();

  // 32 bytes are 256 bits: 51 letters of 5 bits, and a last letter that carries 1 bit
  if (letters.length !== 52) {
    return null;
  }

  const bytes = new Uint8Array(codeBytes);

  let bits = 0;
  let held = 0;
  let index = 0;

  for (const letter of letters) {
    const value = alphabet.indexOf(letter);

    if (value === -1) {
      return null;
    }

    held = (held << 5) | value;
    bits += 5;

    if (bits >= 8 && index < codeBytes) {
      bits -= 8;
      bytes[index] = (held >> bits) & 0xff;
      index += 1;
    }

    held &= (1 << bits) - 1;
  }

  // the 4 bits past the last byte are padding, and a code that sets one is not a code nixie made
  return held === 0 ? bytes : null;
}
