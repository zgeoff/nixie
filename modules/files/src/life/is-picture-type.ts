import { isPicture } from './is-picture.ts';

const PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// false when the type is a picture's and the bytes don't start as one, so a page can't pass for a
// picture. Any other type is taken at its word, because nixie shows none of them.
export function isPictureType(mediaType: string, bytes: Uint8Array): boolean {
  return !PICTURE_TYPES.has(mediaType) || isPicture(mediaType, bytes);
}
