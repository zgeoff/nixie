import type { ForgetDescription, SubjectRef } from '../../system/modules/types.ts';
import { CODING_SUBJECT_TYPE } from './constants.ts';

// What goes with a session that you forget, and what the coding service keeps.
export function describeSessionForget(
  subject: SubjectRef,
): Promise<ForgetDescription<'coding'> | null> {
  if (subject.type !== CODING_SUBJECT_TYPE) {
    return Promise.resolve(null);
  }

  const sentences = [
    'Its name, its brief, its notes, its answers and your messages to it go, also from the conversation.',
    'The coding service keeps its own copy.',
  ];

  return Promise.resolve({ lines: sentences.map((sentence) => ({ sentence, items: [] })) });
}
