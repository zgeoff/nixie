import type { Parsed } from '@heynixie/core';
import type { NoteIDInput } from '../types.ts';
import { parseNoteID } from './parse-note-id.ts';

export function parseNoteIDInput(input: unknown): Parsed<NoteIDInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with noteID' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'noteID');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only noteID` };
  }

  const noteID = parseNoteID(input);

  if (noteID.kind === 'invalid') {
    return noteID;
  }

  return { kind: 'valid', input: { noteID: noteID.input } };
}
