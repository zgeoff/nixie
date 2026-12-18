import type { SubjectRef } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from './constants.ts';

// The session an action came from, or null for an action no session made. The kernel fills the cause
// from the capability, so no input can name another session.
export function pickSessionID(cause: readonly SubjectRef[]): string | null {
  return cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null;
}
