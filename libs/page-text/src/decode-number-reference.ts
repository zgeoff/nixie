// The character of a number reference such as #8217 or #x2019.
export function decodeNumberReference(reference: string): string {
  // A hex one reads as 0x2019 once # is 0, and a decimal one as 08217.
  const code = Number(`0${reference.slice(1)}`);

  if (code === 0 || code > 0x10_ff_ff || (code >= 0xd8_00 && code <= 0xdf_ff)) {
    return '\u{FFFD}';
  }

  // HTML reads these as the characters of windows-1252.
  return code >= 0x80 && code <= 0x9f
    ? new TextDecoder('windows-1252').decode(Uint8Array.of(code))
    : String.fromCodePoint(code);
}
