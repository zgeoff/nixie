import type { WriteTx } from '@heynixie/core';
import { isNoteVisible } from '../state/is-note-visible.ts';
import { parseNoteRow } from '../state/parse-note-row.ts';
import type { NoteRow } from '../types.ts';

// Finds a note by its ID, or by the short ID an imported note carried. A note the actor may not
// see reads as missing.
export function readVisibleNote(tx: WriteTx, noteID: string): NoteRow | undefined {
  const found = tx.get(
    'SELECT * FROM notebook_notes WHERE note_id = ? OR short_id = ? ORDER BY note_id = ? DESC LIMIT 1',
    noteID,
    noteID,
    noteID,
  );

  if (found === undefined) {
    return undefined;
  }

  const row = parseNoteRow(found);

  return isNoteVisible(tx.actor.role, row) ? row : undefined;
}
