import { isOneOf } from '@zgeoff/std';
import { IMAGE_SIZES } from '../constants.ts';
import type { ImageSize } from '../types.ts';

// Whether every provider draws at the size.
export function isImageSize(size: string): size is ImageSize {
  return isOneOf(size, IMAGE_SIZES);
}
