import type { SubjectID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { IMAGE_SUBJECT_TYPE } from '../constants.ts';

export type ImageID = SubjectID<typeof IMAGE_SUBJECT_TYPE>;

// A stored ID, which the kernel branded as it made the picture.
export function toImageID(id: string): ImageID {
  return toTagged<ImageID>(id);
}
