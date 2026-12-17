import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';

// The notes a result names, as sources, kept to the subjects the action read or wrote, because the
// kernel refuses a source the action never touched.
export function pickNoteSources(
  touched: readonly SubjectRef[],
  noteIDs: readonly (string | null | undefined)[],
): SubjectRef[] {
  const named = new Set(noteIDs);

  return touched.filter((subject) => subject.type === NOTE_SUBJECT_TYPE && named.has(subject.id));
}
