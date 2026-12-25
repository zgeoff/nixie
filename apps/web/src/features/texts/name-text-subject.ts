import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A text that a question or an activity row names, by its sender. null once it is forgotten.
export async function nameTextSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const text = await read('texts.read', { textID: subject.id });

    return text.from === null
      ? "a text whose record nixie can't read"
      : `the text from “${text.from}”`;
  } catch (error) {
    if (error instanceof ActionFailureError && error.result.kind === 'refused') {
      return null;
    }

    throw error;
  }
}
