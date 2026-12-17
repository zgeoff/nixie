import type { SubjectRef } from '../modules/types.ts';

// A subject that no module in this build names, or whose feature no longer knows it.
export function formatSubject(subject: SubjectRef): string {
  return `${subject.type} ${subject.id}`;
}
