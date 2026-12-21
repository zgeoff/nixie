// The offset of the first byte after an ID3v2 tag at the start of a file, or 0 for a file with none.
export function skipID3Tag(bytes: Uint8Array): number {
  const hasTag = bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;

  if (!hasTag) {
    return 0;
  }

  // the size is 4 bytes of 7 bits each, and counts neither the header nor a footer
  const size =
    ((bytes[6] ?? 0) & 0x7f) * 2 ** 21 +
    ((bytes[7] ?? 0) & 0x7f) * 2 ** 14 +
    ((bytes[8] ?? 0) & 0x7f) * 2 ** 7 +
    ((bytes[9] ?? 0) & 0x7f);

  const hasFooter = ((bytes[5] ?? 0) & 0x10) !== 0;

  return 10 + size + (hasFooter ? 10 : 0);
}
