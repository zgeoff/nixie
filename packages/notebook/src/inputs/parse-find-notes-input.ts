import type { Parsed } from '@heynixie/core';
import { MAX_FIND_TEXT_LENGTH } from '../constants.ts';
import type { FindNotesInput } from '../types.ts';
import { parseListNotesInput } from './parse-list-notes-input.ts';

const FIND_FIELDS = new Set(['text', 'tag', 'include']);

export function parseFindNotesInput(input: unknown): Parsed<FindNotesInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with text, tag or both' };
  }

  const unknown = Object.keys(input).find((field) => !FIND_FIELDS.has(field));

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; find takes only text, tag and include` };
  }

  const text = 'text' in input ? input.text : undefined;
  const tag = 'tag' in input ? input.tag : undefined;

  if (text === undefined && tag === undefined) {
    return { kind: 'invalid', issue: 'set text, tag or both to say what to find' };
  }

  if (
    text !== undefined &&
    (typeof text !== 'string' || text.trim() === '' || text.length > MAX_FIND_TEXT_LENGTH)
  ) {
    return {
      kind: 'invalid',
      issue: `set text to 1 to ${MAX_FIND_TEXT_LENGTH} characters to look for`,
    };
  }

  if (tag !== undefined && (typeof tag !== 'string' || tag.trim() === '')) {
    return { kind: 'invalid', issue: 'set tag to one tag to look for' };
  }

  const includeOnly = 'include' in input ? { include: input.include } : {};
  const include = parseListNotesInput(includeOnly);

  if (include.kind === 'invalid') {
    return include;
  }

  return {
    kind: 'valid',
    input: {
      ...include.input,
      ...(typeof text === 'string' ? { text: text.trim() } : {}),
      ...(typeof tag === 'string' ? { tag: tag.trim().toLowerCase() } : {}),
    },
  };
}
