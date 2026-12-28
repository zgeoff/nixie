import type { SubjectRef } from '@heynixie/kernel';

interface Referred {
  readonly role: string;
  readonly target: SubjectRef;
}

// The subjects a timer serves, as a table keeps them.
export function formatSubjects(references: readonly Referred[]): string {
  const subjects = references
    .filter((reference) => reference.role === 'serves' || reference.role === 'copies')
    .map((reference) => ({ type: reference.target.type, id: reference.target.id }));

  return JSON.stringify(subjects);
}
