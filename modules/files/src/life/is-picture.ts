const STARTS: Readonly<Record<string, (head: string) => boolean>> = {
  'image/png': (head) => head.startsWith('\u0089PNG\r\n\u001A\n'),
  'image/jpeg': (head) => head.startsWith('\u00FF\u00D8\u00FF'),
  'image/gif': (head) => head.startsWith('GIF87a') || head.startsWith('GIF89a'),
  'image/webp': (head) => head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP',
};

// Whether the type is one of a picture that nixie shows, and the bytes start as one.
export function isPicture(mediaType: string, bytes: Uint8Array): boolean {
  return STARTS[mediaType]?.(String.fromCodePoint(...bytes.subarray(0, 12))) ?? false;
}
