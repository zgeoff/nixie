import { PICTURE_TYPES } from '../constants.ts';
import { isPicture } from './is-picture.ts';

const pictureTypes: ReadonlySet<string> = new Set(PICTURE_TYPES);

// false when the type is a picture's and the bytes don't start as one, so a page can't pass for a
// picture. Any other type is taken at its word, because nixie shows none of them.
export function isPictureType(mediaType: string, bytes: Uint8Array): boolean {
  return !pictureTypes.has(mediaType) || isPicture(mediaType, bytes);
}
