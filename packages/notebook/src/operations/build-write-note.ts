import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseWriteNoteInput } from '../inputs/parse-write-note-input.ts';
import type { NoteWrittenPayload, WriteNoteInput, WriteNoteOutput } from '../types.ts';

export function buildWriteNote(): Operation<WriteNoteInput, WriteNoteOutput> {
  return operation<WriteNoteInput, WriteNoteOutput>({
    parse: parseWriteNoteInput,

    run(tx, input) {
      const payload: NoteWrittenPayload = {
        noteID: tx.newID(),
        shortID: null,
        title: input.title,
        body: input.body,
        tags: input.tags,
        isPrivate: input.isPrivate,
      };

      tx.append({
        kind: 'notebook.written',
        subject: { type: NOTE_SUBJECT_TYPE, id: payload.noteID },
        payload: { ...payload, tags: [...payload.tags] },
        open: { version: 1 },
      });

      return { kind: 'written', noteID: payload.noteID, version: 1 };
    },
  });
}
