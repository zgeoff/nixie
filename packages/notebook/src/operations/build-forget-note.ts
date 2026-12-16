import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import type { ForgetNoteOutput, NoteIDInput } from '../types.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Erases the note's events, links to it or its events (their 'copies' references), and every
// history event those were copied from, so no copy of the text is left in the log.
export function buildForgetNote(): Operation<NoteIDInput, ForgetNoteOutput> {
  return operation<NoteIDInput, ForgetNoteOutput>({
    parse: parseNoteIDInput,

    run(tx, input) {
      const row = readVisibleNote(tx, input.noteID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      if (row.state === 'forgotten') {
        return { kind: 'already-forgotten' };
      }

      const sources = tx
        .all(
          `SELECT copied_from FROM notebook_copies WHERE note_id = ?
           UNION SELECT copied_from FROM notebook_links
             WHERE target_note_id = ? AND copied_from IS NOT NULL`,
          row.note_id,
          row.note_id,
        )
        .map((source) => source['copied_from'])
        .filter((eventID) => typeof eventID === 'string');

      tx.erase({ subject: { type: NOTE_SUBJECT_TYPE, id: row.note_id } });

      for (const eventID of sources) {
        tx.erase({ eventID });
      }

      return { kind: 'forgotten' };
    },
  });
}
