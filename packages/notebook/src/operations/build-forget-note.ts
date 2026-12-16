import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import type { ForgetNoteOutput, NoteIDInput } from '../types.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Erases every event about the note, the links to it through their 'copies' references, and each
// event a version or one of those links was copied from, such as an imported record, so no copy of
// the text is left in the log. The note keeps its ID, times and version numbers.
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
          `SELECT copied_from FROM notebook_versions WHERE note_id = ? AND copied_from IS NOT NULL
           UNION SELECT copied_from FROM notebook_links
             WHERE (from_note_id = ? OR (target_kind = 'note' AND target_id = ?)) AND copied_from IS NOT NULL`,
          row.note_id,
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
