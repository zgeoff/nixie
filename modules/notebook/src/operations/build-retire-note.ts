import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { match } from 'ts-pattern';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import type { NoteIDInput, RetireNoteOutput } from '../types.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Keeps the note, its versions and its links readable, and stops edits. notebook.forget erases it.
export function buildRetireNote(): Operation<NoteIDInput, RetireNoteOutput> {
  return operation<NoteIDInput, RetireNoteOutput>({
    parse: parseNoteIDInput,

    run(tx, input) {
      const row = readVisibleNote(tx, input.noteID);

      if (row === undefined) {
        return { kind: 'not-found' };
      }

      return match(row.state)
        .returnType<RetireNoteOutput>()
        .with('forgotten', () => ({ kind: 'not-found' }))
        .with('retired', () => ({ kind: 'already-retired' }))
        .with('active', () => {
          tx.append({
            kind: 'notebook.retired',
            subject: { type: NOTE_SUBJECT_TYPE, id: row.note_id },
            payload: {},
          });

          return { kind: 'retired' };
        })
        .exhaustive();
    },
  });
}
