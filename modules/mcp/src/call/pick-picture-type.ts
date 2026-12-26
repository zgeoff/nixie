export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

const STARTS: readonly { readonly type: PictureType; readonly start: readonly number[] }[] = [
  { type: 'image/png', start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'image/jpeg', start: [0xff, 0xd8, 0xff] },
  { type: 'image/gif', start: [0x47, 0x49, 0x46, 0x38] },
];

// What kind of picture the bytes are, whatever the server calls them, or null for anything else.
export function pickPictureType(bytes: Uint8Array): PictureType | null {
  const found = STARTS.find((one) => hasBytes(bytes, one.start, 0));

  if (found !== undefined) {
    return found.type;
  }

  // RIFF, a length of four bytes, then WEBP.
  const isWebP =
    hasBytes(bytes, [0x52, 0x49, 0x46, 0x46], 0) && hasBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8);

  return isWebP ? 'image/webp' : null;
}

function hasBytes(bytes: Uint8Array, wanted: readonly number[], at: number): boolean {
  return wanted.every((byte, index) => bytes[at + index] === byte);
}
