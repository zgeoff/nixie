import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import { toNoteView } from '../state/to-note-view.ts';
import type { NoteIDInput, ReadNoteOutput } from '../types.ts';
import { readNoteContent } from './read-note-content.ts';
import { readVisibleLinks } from './read-visible-links.ts';
import { readVisibleNote } from './read-visible-note.ts';

export function buildReadNote(): Operation<NoteIDInput, ReadNoteOutput> {
  return operation<NoteIDInput, ReadNoteOutput>({
    parse: parseNoteIDInput,

    run(tx, input) {
      const row = readVisibleNote(tx, input.noteID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      const content = readNoteContent(tx, row);

      if (content === null) {
        return { kind: 'found', note: toNoteView(row, null, [], []) };
      }

      const visible = readVisibleLinks(tx, row.note_id);

      return { kind: 'found', note: toNoteView(row, content, visible.links, visible.linkedFrom) };
    },
  });
}
