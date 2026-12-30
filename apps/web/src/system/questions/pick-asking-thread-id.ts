import { THREAD_SUBJECT_TYPE } from '../subjects/constants.ts';
import type { Question } from './types.ts';

// The thread that a question or an action came from: the last one its cause names, or null when no
// thread asked. A script runs on a thread of its own, which the cause names first.
export function pickAskingThreadID(asked: Pick<Question, 'cause'>): string | null {
  return asked.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE)?.id ?? null;
}
