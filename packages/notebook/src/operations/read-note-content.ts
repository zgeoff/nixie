import type { WriteTx } from '@heynixie/core';
import type { NoteContent, NoteRow } from '../types.ts';
import { readVersionContent } from './read-version-content.ts';

// The note's current content, opened from the event that wrote it; null for a forgotten note.
export function readNoteContent(tx: WriteTx, row: NoteRow): NoteContent | null {
  if (row.state === 'forgotten' || row.content_event_id === null) {
    return null;
  }

  return readVersionContent(tx, row.content_event_id, row.version);
}
