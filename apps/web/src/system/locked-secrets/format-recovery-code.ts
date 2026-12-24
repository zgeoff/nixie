const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// The 32 bytes of a recovery code as text: 52 letters and digits of base32 with no padding, in
// groups of 4 with a space between them.
export function formatRecoveryCode(code: Uint8Array<ArrayBuffer>): string {
  const letters: string[] = [];
  let bits = 0;
  let held = 0;

  for (const byte of code) {
    held = (held << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      bits -= 5;

      letters.push(alphabet.charAt((held >> bits) & 31));
    }

    held &= (1 << bits) - 1;
  }

  // the last letter carries the bits left over, with zeros after them
  if (bits > 0) {
    letters.push(alphabet.charAt((held << (5 - bits)) & 31));
  }

  return (letters.join('').match(/.{1,4}/gu) ?? []).join(' ');
}
