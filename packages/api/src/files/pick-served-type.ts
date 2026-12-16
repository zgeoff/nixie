// A browser renders these as images only, never as a page, so they keep their type.
const SHOWN_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// The type a file is served with. Anything else, HTML and SVG included, goes out as bytes to
// download, so a blob URL a client makes can never run as a page in nixie's origin.
export function pickServedType(mediaType: string): string {
  return SHOWN_TYPES.has(mediaType.toLowerCase())
    ? mediaType.toLowerCase()
    : 'application/octet-stream';
}
