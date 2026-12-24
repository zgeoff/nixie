import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { nameImage } from './name-image.ts';

// An image that a question or an activity row names. null once it is forgotten.
export async function nameImageSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  const image = await read('images.read', { imageID: subject.id });

  return image.isForgotten ? null : `the image “${nameImage(image)}”`;
}
