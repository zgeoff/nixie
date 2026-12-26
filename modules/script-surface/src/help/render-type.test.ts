import { expect, test } from 'bun:test';
import { renderType } from './render-type.ts';

test('it leaves the descriptions out of a sketch', () => {
  const when = {
    description: 'When to water',
    anyOf: [{ const: 'dawn', description: 'As the sun rises' }, { type: 'null' }],
  };

  const schema = { type: 'array', items: { type: 'object', properties: { when } } };

  expect(renderType(schema, false)).toBe('({ when?: "dawn" | null })[]');
});

test.each([
  [{ type: 'string' }, 'string'],
  [{ type: ['string', 'null'] }, 'string | null'],
  [{ const: 'red' }, '"red"'],
  [{ enum: ['red', 'white'] }, '"red" | "white"'],
  [{ type: 'array', items: { type: 'number' } }, '(number)[]'],
  [{ type: 'object', properties: {} }, '{}'],
  [
    {
      type: 'object',
      properties: { bed: { type: 'string', description: 'Its name' }, depth: { type: 'number' } },
      required: ['bed'],
    },
    '{ bed: string /* Its name */; depth?: number }',
  ],
  [
    { anyOf: [{ const: 'dawn', description: 'As the sun rises' }, { type: 'null' }] },
    '"dawn" /* As the sun rises */ | null',
  ],
  [
    { type: ['object', 'null'], properties: { bed: { type: 'string' } } },
    '{ bed?: string } | null',
  ],
  [true, 'unknown'],
])('it writes the schema %j as a short type', (schema, type) => {
  expect(renderType(schema)).toBe(type);
});
