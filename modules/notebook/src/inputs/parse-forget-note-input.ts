import type { Parsed } from '@heynixie/core';
import type { ForgetNoteInput } from '../types.ts';
import { parseNoteID } from './parse-note-id.ts';

export function parseForgetNoteInput(input: unknown): Parsed<ForgetNoteInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with noteID and the version you read' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'noteID' && field !== 'version');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only noteID and version` };
  }

  const noteID = parseNoteID(input);

  if (noteID.kind === 'invalid') {
    return noteID;
  }

  if (
    !('version' in input) ||
    typeof input.version !== 'number' ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1
  ) {
    return {
      kind: 'invalid',
      issue: 'set version to the version notebook.read returned',
    };
  }

  return { kind: 'valid', input: { noteID: noteID.input, version: input.version } };
}
