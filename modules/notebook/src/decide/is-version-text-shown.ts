import type { NoteState } from '../types.ts';

// A version written while the note was private shows its text only to the assistant, even after the
// note became public. A forgotten note's versions show no text to anyone. Anything else shows its
// number, time and author only, and its event is never opened.
export function isVersionTextShown(
  isAssistant: boolean,
  noteState: NoteState,
  isVersionPrivate: boolean,
): boolean {
  if (noteState === 'forgotten') {
    return false;
  }

  return !isVersionPrivate || isAssistant;
}
