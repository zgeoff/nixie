import type { PictureLimit } from '../../types.ts';
import { DEFAULT_PICTURE_LIMIT } from '../constants.ts';

// A model that gives no limit gets the default. Null means it sees no pictures.
export function pickPictureLimit(model: PictureLimit | null | undefined): PictureLimit | null {
  return model === undefined ? DEFAULT_PICTURE_LIMIT : model;
}
