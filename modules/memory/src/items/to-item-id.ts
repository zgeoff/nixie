import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// The kernel brands each subject ID it mints; a row read back holds the same ID as plain text.
export function toItemID(id: string): SubjectID<'memory.item'> {
  invariant(isItemID(id), 'a memory item ID is never empty');

  return id;
}

function isItemID(id: string): id is SubjectID<'memory.item'> {
  return id !== '';
}
