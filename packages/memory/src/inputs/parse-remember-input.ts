import type { Parsed } from '@heynixie/core';
import type { RememberInput } from '../types.ts';
import { parseContentFields } from './parse-content-fields.ts';

const REMEMBER_FIELDS = new Set([
  'text',
  'subject',
  'eventIDs',
  'gist',
  'topic',
  'triggers',
  'until',
  'untilMs',
  'isPinned',
]);

export function parseRememberInput(input: unknown): Parsed<RememberInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with text and subject' };
  }

  const unknown = Object.keys(input).find((field) => !REMEMBER_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; remember takes only ${[...REMEMBER_FIELDS].join(', ')}`,
    };
  }

  if (!('text' in input) || !('subject' in input)) {
    return {
      kind: 'invalid',
      issue: "set text to the fact, and subject to 'owner', 'shared' or 'self'",
    };
  }

  if ('isPinned' in input && typeof input.isPinned !== 'boolean') {
    return { kind: 'invalid', issue: 'set isPinned to true or false' };
  }

  const fields = parseContentFields(input);

  if (fields.kind === 'invalid') {
    return fields;
  }

  const isPinned = 'isPinned' in input && input.isPinned === true;

  return {
    kind: 'valid',
    input: {
      text: fields.input.text ?? '',
      subject: fields.input.subject ?? 'owner',
      eventIDs: fields.input.eventIDs ?? [],
      gist: fields.input.gist ?? '',
      topic: fields.input.topic ?? '',
      triggers: fields.input.triggers ?? [],
      untilMs: fields.input.untilMs ?? null,
      isPinned,
    },
  };
}
