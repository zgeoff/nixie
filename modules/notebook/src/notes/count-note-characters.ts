import type { NoteContent } from '../types.ts';
import { getNoteText } from './get-note-text.ts';

// An emoji takes two places in a string, and counts as one character.
export function countNoteCharacters(content: Pick<NoteContent, 'body' | 'checklist'>): number {
  return [...getNoteText(content)].length;
}
