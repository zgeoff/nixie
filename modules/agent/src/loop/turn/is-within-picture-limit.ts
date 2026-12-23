import type { PictureLimit } from '../../types.ts';

export function isWithinPictureLimit(tally: PictureLimit, limit: PictureLimit): boolean {
  return tally.count <= limit.count && tally.bytes <= limit.bytes;
}
