import type { Parsed } from '@heynixie/core';
import type { WriteNoteInput } from '../types.ts';
import { parseContentFields } from './parse-content-fields.ts';

const WRITE_FIELDS = new Set(['title', 'body', 'tags', 'isPrivate']);

export function parseWriteNoteInput(input: unknown): Parsed<WriteNoteInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with title and body' };
  }

  const unknown = Object.keys(input).find((field) => !WRITE_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; write takes only title, body, tags and isPrivate`,
    };
  }

  if (!('title' in input)) {
    return { kind: 'invalid', issue: 'set title to a few words that name the note' };
  }

  if (!('body' in input)) {
    return { kind: 'invalid', issue: 'set body to the text of the note' };
  }

  const fields = parseContentFields(input);

  if (fields.kind === 'invalid') {
    return fields;
  }

  return {
    kind: 'valid',
    input: {
      title: fields.input.title ?? '',
      body: fields.input.body ?? '',
      tags: fields.input.tags ?? [],
      isPrivate: fields.input.isPrivate ?? false,
    },
  };
}
