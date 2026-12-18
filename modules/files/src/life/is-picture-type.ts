const STARTS: Readonly<Record<string, (head: string) => boolean>> = {
  'image/png': (head) => head.startsWith('\u0089PNG'),
  'image/jpeg': (head) => head.startsWith('\u00FF\u00D8\u00FF'),
  'image/gif': (head) => head.startsWith('GIF8'),
  'image/webp': (head) => head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP',
};

// false when the type is a picture's and the bytes don't start as one, so a page can't pass for a
// picture. Any other type is taken at its word, because nixie shows none of them.
export function isPictureType(mediaType: string, bytes: Uint8Array): boolean {
  const isStart = STARTS[mediaType];

  return isStart === undefined || isStart(String.fromCodePoint(...bytes.subarray(0, 12)));
}
