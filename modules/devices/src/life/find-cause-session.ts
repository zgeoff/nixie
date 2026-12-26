import type { SubjectRef } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';

// The session that an action names in its cause, or null when no session asked for it.
export function findCauseSession(cause: readonly SubjectRef[]): string | null {
  return cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null;
}
