import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { nameImage } from './name-image.ts';
import { parseForgottenImage } from './parse-forgotten-image.ts';

// An image that a question or an activity row names. null once it is forgotten.
export async function nameImageSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const image = await read('images.read', { imageID: subject.id });

    return `the image “${nameImage(image)}”`;
  } catch (error) {
    if (parseForgottenImage(error) === null) {
      throw error;
    }

    return null;
  }
}
