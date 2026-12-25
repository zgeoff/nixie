import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinksTable, NoteRow, Reader } from '../types.ts';
import { isNoteShown } from './is-note-shown.ts';

// A forgotten target shows as gone to every reader, because nothing left says that it was private.
export function isTargetShown(
  reader: Reader,
  rows: ReadonlyMap<string, NoteRow>,
  link: Pick<LinksTable, 'to_type' | 'to_id'>,
): boolean {
  const target = link.to_type === NOTE_SUBJECT_TYPE ? rows.get(link.to_id) : undefined;

  return target === undefined || isNoteShown(reader, target);
}
