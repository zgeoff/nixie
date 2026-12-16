import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseEditNoteInput } from '../inputs/parse-edit-note-input.ts';
import type { EditNoteInput, EditNoteOutput, NoteContent } from '../types.ts';
import { readVersionContent } from './read-version-content.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Each edit makes a new version that holds the note's whole content, so every past version reads
// on its own. An edit made from an older version, or that changes nothing, makes no version.
export function buildEditNote(): Operation<EditNoteInput, EditNoteOutput> {
  return operation<EditNoteInput, EditNoteOutput>({
    parse: parseEditNoteInput,

    run(tx, input) {
      const row = readVisibleNote(tx, input.noteID);

      if (row === undefined || row.state === 'forgotten') {
        return { kind: 'not-found' };
      }

      if (row.state === 'retired') {
        return { kind: 'retired', noteID: row.note_id };
      }

      if (input.version !== undefined && input.version !== row.version) {
        return { kind: 'stale', noteID: row.note_id, version: row.version };
      }

      invariant(row.content_event_id !== null, 'an active note keeps the event of its content');

      const current = readVersionContent(tx, row.content_event_id, row.version);

      const next: NoteContent = {
        title: input.title ?? current.title,
        body: input.body ?? current.body,
        tags: input.tags ?? current.tags,
        isPrivate: input.isPrivate ?? current.isPrivate,
      };

      if (JSON.stringify(next) === JSON.stringify(current)) {
        return { kind: 'unchanged', noteID: row.note_id, version: row.version };
      }

      const version = row.version + 1;

      tx.append({
        kind: 'notebook.edited',
        subject: { type: NOTE_SUBJECT_TYPE, id: row.note_id },
        payload: { version, ...next, tags: [...next.tags] },
        open: { version },
      });

      return { kind: 'edited', noteID: row.note_id, version };
    },
  });
}
