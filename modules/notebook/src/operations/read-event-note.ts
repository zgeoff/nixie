import type { WriteTx } from '@heynixie/core';
import { parseNoteRow } from '../state/parse-note-row.ts';
import type { NoteRow } from '../types.ts';

// The note an event belongs to: a notebook event about it, or a history record copied into it.
// undefined for an event outside the notebook.
export function readEventNote(tx: WriteTx, eventID: string): NoteRow | undefined {
  const found = tx.get(
    `SELECT notes.* FROM notebook_notes AS notes
      WHERE notes.note_id IN (
        SELECT note_id FROM notebook_note_events WHERE event_id = ?
        UNION SELECT note_id FROM notebook_copies WHERE copied_from = ?
      )
      LIMIT 1`,
    eventID,
    eventID,
  );

  return found === undefined ? undefined : parseNoteRow(found);
}
