import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { FILE_SUBJECT_TYPE, RUN_SUBJECT_TYPE } from '../constants.ts';

type CodeSubjectType = typeof RUN_SUBJECT_TYPE | typeof FILE_SUBJECT_TYPE;

// The kernel brands each subject ID it mints; a row read back holds the same ID as plain text.
export function toSubjectID<const Type extends CodeSubjectType>(
  _type: Type,
  id: string,
): SubjectID<Type> {
  invariant(isSubjectID<Type>(id), 'a code subject ID is never empty');

  return id;
}

function isSubjectID<Type extends CodeSubjectType>(id: string): id is SubjectID<Type> {
  return id !== '';
}
