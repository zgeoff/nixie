import { PICTURE_LIMITS, RECORDING_LIMITS } from './constants.ts';
import { isHEICPicture } from './is-heic-picture.ts';
import type { AttachedFile } from './types.ts';

export function pickFileKind(file: Pick<File, 'name' | 'type'>): AttachedFile['kind'] {
  if (PICTURE_LIMITS.types.has(file.type) || isHEICPicture(file)) {
    return 'picture';
  }

  return RECORDING_LIMITS.types.has(file.type) ? 'recording' : 'file';
}
