import type { Parsed } from '@heynixie/core';
import type { EditInput } from '../types.ts';
import { parseContentFields } from './parse-content-fields.ts';
import { parseItemReference } from './parse-item-reference.ts';

const EDIT_FIELDS = new Set([
  'item',
  'version',
  'text',
  'subject',
  'eventIDs',
  'gist',
  'topic',
  'triggers',
  'until',
  'untilMs',
]);

// Each field left out keeps the item's current value.
export function parseEditInput(input: unknown): Parsed<EditInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with item, version and the fields to change' };
  }

  const unknown = Object.keys(input).find((field) => !EDIT_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; edit takes only ${[...EDIT_FIELDS].join(', ')}`,
    };
  }

  const reference = parseItemReference(input);

  if (reference.kind === 'invalid') {
    return reference;
  }

  const fields = parseContentFields(input);

  if (fields.kind === 'invalid') {
    return fields;
  }

  if (Object.keys(input).length === 2) {
    return { kind: 'invalid', issue: 'set at least one field to change' };
  }

  return { kind: 'valid', input: { ...reference.input, ...fields.input } };
}
