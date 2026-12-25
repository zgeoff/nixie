import type { NoteRow, Reader } from '../types.ts';

export function isNoteShown(reader: Reader, note: Pick<NoteRow, 'isPrivate'>): boolean {
  return reader.showsPrivate || !note.isPrivate;
}
