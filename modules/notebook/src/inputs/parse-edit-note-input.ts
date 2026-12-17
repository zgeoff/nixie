import type { Parsed } from '@heynixie/core';
import type { EditNoteInput } from '../types.ts';
import { parseContentFields } from './parse-content-fields.ts';
import { parseNoteID } from './parse-note-id.ts';

const EDIT_FIELDS = new Set(['noteID', 'version', 'title', 'body', 'tags', 'isPrivate']);

export function parseEditNoteInput(input: unknown): Parsed<EditNoteInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with noteID and the fields to change' };
  }

  const unknown = Object.keys(input).find((field) => !EDIT_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; edit takes only noteID, version, title, body, tags and isPrivate`,
    };
  }

  const noteID = parseNoteID(input);

  if (noteID.kind === 'invalid') {
    return noteID;
  }

  const version = 'version' in input ? input.version : undefined;

  if (
    version !== undefined &&
    (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)
  ) {
    return {
      kind: 'invalid',
      issue: 'set version to the version you read, from notebook.read or notebook.versions',
    };
  }

  const contentFields = Object.keys(input).filter((key) => key !== 'noteID' && key !== 'version');

  if (contentFields.length === 0) {
    return {
      kind: 'invalid',
      issue: 'set at least one of title, body, tags and isPrivate to change',
    };
  }

  const fields = parseContentFields(input);

  if (fields.kind === 'invalid') {
    return fields;
  }

  return {
    kind: 'valid',
    input: {
      noteID: noteID.input,
      ...(version === undefined ? {} : { version }),
      ...fields.input,
    },
  };
}
