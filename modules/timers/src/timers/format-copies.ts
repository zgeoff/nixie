import type { SubjectRef } from '@heynixie/kernel';

interface Referred {
  readonly role: string;
  readonly target: SubjectRef;
}

// The subjects that an event copies, as a table keeps them.
export function formatCopies(references: readonly Referred[]): string {
  const copies = references
    .filter((reference) => reference.role === 'copies')
    .map((reference) => ({ type: reference.target.type, id: reference.target.id }));

  return JSON.stringify(copies);
}
