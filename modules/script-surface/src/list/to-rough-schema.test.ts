import { expect, test } from 'bun:test';
import { renderType } from '../help/render-type.ts';
import { toRoughSchema } from './to-rough-schema.ts';

test.each([
  ['a list of texts as a string', { enum: ['ripe', 'green'] }, 'string'],
  ['a constant as it is', { const: 'found' }, '"found"'],
  ['a list of numbers as it is', { enum: [1, 2] }, '1 | 2'],
  [
    'the fields of a record in a wrapper, and none further down',
    {
      type: 'object',
      properties: {
        bed: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            soil: { type: 'object', properties: { depth: { type: 'number' } } },
          },
          required: ['name', 'soil'],
        },
      },
      required: ['bed'],
    },
    '{ bed: { name: string; soil: object } }',
  ],
  [
    'the fields of each item of a page',
    {
      type: 'object',
      properties: {
        beds: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' } } },
        },
      },
      required: ['beds'],
    },
    '{ beds: ({ name?: string })[] }',
  ],
  [
    'two alike results once',
    { anyOf: [{ enum: ['ripe'] }, { enum: ['green'] }, { type: 'null' }] },
    'string | null',
  ],
])('it shows %s', (_name, schema, sketch) => {
  expect(renderType(toRoughSchema(schema), false)).toBe(sketch);
});
