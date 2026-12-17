import { expect, test } from 'bun:test';
import { isOutsideText } from './is-outside-text.ts';

test.each([
  [
    'a field marked outside text',
    { type: 'object', properties: { text: { type: 'string', meaning: 'outside-text' } } },
    true,
  ],
  [
    'one inside a list',
    { type: 'array', items: { type: 'string', meaning: 'outside-text' } },
    true,
  ],
  [
    "fields that mix outside text with nixie's own",
    {
      type: 'object',
      properties: {
        text: { type: 'string', meaning: 'outside-text' },
        fetchedAtMs: { type: 'integer' },
      },
    },
    false,
  ],
  [
    'a nullable field marked inside its union',
    {
      type: 'object',
      properties: {
        text: { anyOf: [{ type: 'string', meaning: 'outside-text' }, { type: 'null' }] },
      },
    },
    true,
  ],
  [
    "a union with one branch of nixie's own",
    { anyOf: [{ type: 'string', meaning: 'outside-text' }, { type: 'integer' }] },
    false,
  ],
  [
    'only owner text',
    { type: 'object', properties: { text: { type: 'string', meaning: 'owner-text' } } },
    false,
  ],
])('it answers %s', (_, schema, isOutside) => {
  expect(isOutsideText(schema)).toBe(isOutside);
});
