import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// A row read back holds the ID of a subject as plain text.
export function toSubjectID<const Type extends 'calls.call' | 'threads.thread'>(
  id: string,
  type: Type,
): SubjectID<Type> {
  invariant(isSubjectID(id, type), `a ${type} ID is never empty`);

  return id;
}

function isSubjectID<const Type extends string>(id: string, type: Type): id is SubjectID<Type> {
  return id !== '' && type.includes('.');
}
