const HEX = /^[0-9A-Fa-f]{2}$/u;

// Reads quoted-printable text, each of whose characters stands for one byte, into bytes. A soft line
// break joins its lines.
export function decodeQuotedPrintable(text: string): Uint8Array {
  const joined = text.replaceAll(/=\r?\n/gu, '');

  const bytes = new Uint8Array(joined.length);

  let length = 0;

  for (let index = 0; index < joined.length; index += 1) {
    const hex = joined[index] === '=' ? joined.slice(index + 1, index + 3) : '';

    if (HEX.test(hex)) {
      bytes[length] = Number.parseInt(hex, 16);
      index += 2;
    } else {
      bytes[length] = joined.codePointAt(index) ?? 0;
    }

    length += 1;
  }

  return bytes.slice(0, length);
}
