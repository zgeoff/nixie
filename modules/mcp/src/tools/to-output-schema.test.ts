import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { toOutputSchema } from './to-output-schema.ts';

test('it checks data against a deep form that would grow at each step', () => {
  const form = Array.from({ length: 30 }).reduce<JsonObject>(
    (inner) => ({
      type: ['object', 'object'],
      required: ['row', 'bed'],
      additionalProperties: inner,
    }),
    { type: 'object' },
  );

  expect(toOutputSchema(form)?.safeParse({ row: 1, bed: 2 }).success).toBe(false);
});

test('it checks data against a form, and shows the form with its references filled in, as text from outside', () => {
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

test('it shows the values that the form gives to choose from as they are', () => {
  const properties = {
    tree: { enum: ['pear', null] },
    row: { const: null },
    enum: { type: 'string' },
  };

  const schema = toOutputSchema({ type: 'object', properties });

  invariant(schema);

  expect(z.toJSONSchema(schema)).toMatchObject({ properties });
});

test('it returns nothing for a form that points at a part it does not have', () => {
  const schema = toOutputSchema({ type: 'object', properties: { tree: { $ref: '#/$defs/no' } } });

  expect(schema).toBeNull();
});

test('it shows a form whose example or default points at a part over and over, without either', () => {
  const parts = Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => {
      const next = { $ref: `#/$defs/d${index + 1}` };

      return [`d${index}`, { type: 'string', default: [next, next], examples: [next, next] }];
    }),
  );

  const schema = toOutputSchema({
    type: 'object',
    properties: { tree: { $ref: '#/$defs/d0' } },
    $defs: parts,
  });

  invariant(schema);

  expect(z.toJSONSchema(schema)).toMatchObject({ properties: { tree: { type: 'string' } } });
});

test('it shows what stands beside a reference, and a part inside itself as any value', () => {
  const schema = toOutputSchema({
    type: 'object',
    properties: { tree: { $ref: '#/$defs/tree', maxProperties: 2 } },
    $defs: { tree: { type: 'object', properties: { graft: { $ref: '#/$defs/tree' } } } },
  });

  invariant(schema);

  expect(z.toJSONSchema(schema)).toMatchObject({
    properties: {
      tree: { maxProperties: 2, allOf: [{ type: 'object', properties: { graft: {} } }] },
    },
  });
});
