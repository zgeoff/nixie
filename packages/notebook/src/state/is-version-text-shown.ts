import type { NoteState, VersionRow } from '../types.ts';

// A version written while the note was private shows its text only to the assistant, even after the
// note became public. A forgotten note's versions show no text to anyone. Anything else shows its
// number, time and author only, and its event is never opened.
export function isVersionTextShown(
  role: string,
  noteState: NoteState,
  row: Pick<VersionRow, 'is_private'>,
): boolean {
  if (noteState === 'forgotten') {
    return false;
  }

  return row.is_private === 0 || role === 'assistant';
}
