import type { NoteContent } from '../types.ts';
import { getNoteText } from './get-note-text.ts';

// An emoji takes two places in a string, and counts as one character.
export function countNoteCharacters(content: Pick<NoteContent, 'body' | 'checklist'>): number {
  const text = getNoteText(content);
  const wide = text.match(/[\u{10000}-\u{10FFFF}]/gu)?.length ?? 0;

  return text.length - wide;
}
