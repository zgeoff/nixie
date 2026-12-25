import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';

// The sources of a result: each record the action opened, such as a message whose first words it
// shows, but not a note that it opened only to filter, whose forget leaves the result as it is.
export function pickNoteSources(
  opened: readonly SubjectRef[],
  noteIDs: readonly string[],
): SubjectRef[] {
  const shown = new Set(noteIDs);

  return opened.filter((subject) => subject.type !== NOTE_SUBJECT_TYPE || shown.has(subject.id));
}
