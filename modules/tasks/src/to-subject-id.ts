import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// The kernel brands each subject ID it mints; a row read back holds the same ID as plain text.
export function toSubjectID<
  const Type extends 'tasks.task' | 'tasks.run' | 'threads.wait' | 'threads.message',
>(id: string, type: Type): SubjectID<Type> {
  invariant(isSubjectID(id, type), `a ${type} ID is never empty`);

  return id;
}

function isSubjectID<const Type extends string>(id: string, type: Type): id is SubjectID<Type> {
  return id !== '' && type.includes('.');
}
