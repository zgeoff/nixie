import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';

// The notes a result shows, as its sources, kept to those the action opened, because the kernel
// refuses any other. A note that was opened only to filter it leaves the result out of its forget.
export function pickNoteSources(
  opened: readonly SubjectRef[],
  noteIDs: readonly string[],
): SubjectRef[] {
  const shown = new Set(noteIDs);

  return opened.filter((subject) => subject.type === NOTE_SUBJECT_TYPE && shown.has(subject.id));
}
