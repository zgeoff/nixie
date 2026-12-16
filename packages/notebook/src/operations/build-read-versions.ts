import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import { isVersionTextShown } from '../state/is-version-text-shown.ts';
import { parseVersionRow } from '../state/parse-version-row.ts';
import { toVersionView } from '../state/to-version-view.ts';
import type { NoteIDInput, ReadVersionsOutput } from '../types.ts';
import { readVersionContent } from './read-version-content.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Every version of a note, oldest first. Whoever may see the note sees each of its versions, and
// only the assistant sees the text of a version that was private. Only shown text is opened.
export function buildReadVersions(): Operation<NoteIDInput, ReadVersionsOutput> {
  return operation<NoteIDInput, ReadVersionsOutput>({
    parse: parseNoteIDInput,

    run(tx, input) {
      const note = readVisibleNote(tx, input.noteID);

      if (note === undefined) {
        return { kind: 'not-found' };
      }

      const versions = tx
        .all('SELECT * FROM notebook_versions WHERE note_id = ? ORDER BY version', note.note_id)
        .map((found) => {
          const row = parseVersionRow(found);
          const isShown = isVersionTextShown(tx.actor.role, note.state, row);
          const content = isShown ? readVersionContent(tx, row.event_id, row.version) : null;

          return toVersionView(row, content);
        });

      return { kind: 'found', versions };
    },
  });
}
