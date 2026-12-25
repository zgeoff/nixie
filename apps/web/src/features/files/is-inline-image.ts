// The types nixie serves as themselves. nixie serves every other file as bytes to download.
const inlineTypes: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// Whether a page can show the file as an image. An SVG can hold a program, so it is only downloaded.
export function isInlineImage(mediaType: string): boolean {
  return inlineTypes.has(mediaType);
}
