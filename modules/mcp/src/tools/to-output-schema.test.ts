import { expect, test } from 'bun:test';
import { z } from 'zod';
import { toOutputSchema } from './to-output-schema.ts';

test('it checks data against the form, and shows the form with its references filled in, as text from outside', () => {
  const schema = toOutputSchema({
    type: 'object',
    properties: { tree: { $ref: '#/$defs/tree' } },
    $defs: { tree: { type: 'object', properties: { ageYears: { type: 'integer' } } } },
  });

  const nested = schema === null ? null : z.toJSONSchema(z.object({ data: schema }));

  expect({
    fits: schema?.safeParse({ tree: { ageYears: 12 } }).success,
    misses: schema?.safeParse({ tree: { ageYears: 'old' } }).success,
    shown: nested?.properties?.['data'],
  }).toStrictEqual({
    fits: true,
    misses: false,
    shown: {
      type: 'object',
      properties: { tree: { type: 'object', properties: { ageYears: { type: 'integer' } } } },
      field: 'outside-text',
    },
  });
});

test('it returns nothing for a form that points at a part it does not have', () => {
  const schema = toOutputSchema({ type: 'object', properties: { tree: { $ref: '#/$defs/no' } } });

  expect(schema).toBeNull();
});
