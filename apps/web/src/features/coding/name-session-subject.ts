import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { readCodingRefusal } from './read-coding-refusal.ts';

// A session that a question or an activity row names, or null for one that is forgotten.
export async function nameSessionSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  try {
    const session = await read('coding.open', { codingID: subject.id });

    return session.name === '' ? null : `the coding session “${session.name}”`;
  } catch (error) {
    if (readCodingRefusal(error) === 'unknown-session') {
      return null;
    }

    throw error;
  }
}
