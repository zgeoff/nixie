import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { toInputSchema } from './to-input-schema.ts';

test('it checks a call against the form, and shows the form as the server gave it', () => {
  const form = {
    type: 'object',
    properties: { row: { type: 'integer', minimum: 1 }, name: { type: 'string', pattern: '^p' } },
    required: ['row'],
    additionalProperties: true,
  };

  const schema = toInputSchema(form);

  expect({
    fits: schema?.safeParse({ row: 2 }).success,
    misses: schema?.safeParse({ row: 0 }).success,
    shown: schema === null ? null : z.toJSONSchema(schema),
  }).toStrictEqual({ fits: true, misses: false, shown: expect.objectContaining(form) });
});

test.each([
  ['fits', 'pear', true],
  ['breaks', 'plum tree 3', false],
])('it checks an argument that %s the pattern of its form', (_name, name, fits) => {
  const schema = toInputSchema({
    type: 'object',
    properties: { name: { type: 'string', pattern: '^[a-z]+$' } },
  });

  expect(schema?.safeParse({ name }).success).toBe(fits);
});

test('it takes an example that looks like a reference, because no check reads it', () => {
  const schema = toInputSchema({ type: 'object', examples: [{ $ref: 'row 3' }] });

  expect(schema).not.toBeNull();
});

test('it adds no default of the server to a call, and still wants an argument that is required', () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { type: 'integer', default: 3 }, depth: { type: 'integer', default: 20 } },
    required: ['row'],
  });

  expect([schema?.safeParse({ row: 1 }).data, schema?.safeParse({}).success]).toStrictEqual([
    { row: 1 },
    false,
  ]);
});

test.each([
  ['a form for something other than an object', { type: 'string' }],
  [
    'a form that points at a part it does not have',
    { type: 'object', properties: { row: { $ref: '#/$defs/row' } } },
  ],
  [
    'a form with a type that does not exist',
    { type: 'object', properties: { row: { type: 'tree' } } },
  ],
  [
    'a form with a pattern that does not work',
    { type: 'object', properties: { row: { type: 'string', pattern: '(' } } },
  ],
  [
    'a form that points at a part named like one of every object',
    {
      type: 'object',
      properties: { row: { $ref: '#/$defs/constructor' } },
      $defs: { row: {} },
    },
  ],
  [
    'a form that points at a missing part in an argument named like a keyword',
    { type: 'object', properties: { enum: { $ref: '#/$defs/no' } } },
  ],
  [
    'a form with a part that is only itself',
    {
      type: 'object',
      properties: { row: { $ref: '#/$defs/row' } },
      $defs: { row: { $ref: '#/$defs/row' } },
    },
  ],
])('it returns null for %s', (_name, form) => {
  expect(toInputSchema(form)).toBeNull();
});

test('it checks a call against a form that holds itself', () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { type: 'integer' }, next: { $ref: '#' } },
  });

  expect([
    schema?.safeParse({ next: { next: { row: 1 } } }).success,
    schema?.safeParse({ next: { next: { row: 'one' } } }).success,
  ]).toStrictEqual([true, false]);
});

test.each<[string, JsonObject, JsonObject]>([
  ['not', { not: { required: ['row', 'bed'] } }, { row: 1, bed: 2 }],
  ['if', { if: { required: ['row'] }, else: { required: ['bed'] } }, {}],
  ['patternProperties', { patternProperties: { '^x-': { type: 'string' } } }, { 'x-row': 1 }],
])('it checks a call against a form that uses %s', (_name, rest, breaks) => {
  const schema = toInputSchema({ type: 'object', ...rest });

  expect([schema?.safeParse({ bed: 2 }).success, schema?.safeParse(breaks).success]).toStrictEqual([
    true,
    false,
  ]);
});

test('it says where a call breaks the form, and what the form wants there', () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { beds: { type: 'array', items: { type: 'integer' } } },
  });

  expect(schema?.safeParse({ beds: [1, 'two'] }).error?.issues).toStrictEqual([
    { code: 'custom', path: ['beds', 1], message: 'must be integer' },
  ]);
});

test.each([
  ['says nothing of others', {}, { row: 2, note: 'pear' }, true],
  ['takes any other', { additionalProperties: true }, { row: 2, note: 'pear' }, true],
  ['takes others of one form', { additionalProperties: { type: 'string' } }, { note: 'p' }, true],
  ['wants another form of it', { additionalProperties: { type: 'string' } }, { note: 7 }, false],
  ['takes no other', { additionalProperties: false }, { row: 2, note: 'pear' }, false],
  ['needs one that it does not name', { required: ['note'] }, { note: 'pear' }, true],
])(
  'it goes by the form for an argument that it does not name, when the form %s',
  (_name, rest, input, fits) => {
    const schema = toInputSchema({
      type: 'object',
      properties: { row: { type: 'integer' } },
      ...rest,
    });

    const parsed = schema?.safeParse(input);

    expect([parsed?.success, parsed?.data]).toStrictEqual([fits, fits ? input : undefined]);
  },
);

test('it checks a deep form whose required arguments fall under the form of the rest', () => {
  const form = Array.from({ length: 30 }).reduce<JsonObject>(
    (inner) => ({ type: 'object', required: ['row', 'bed'], additionalProperties: inner }),
    { type: 'object' },
  );

  const schema = toInputSchema(form);

  expect([
    schema?.safeParse({ row: { row: {}, bed: {} } }).success,
    schema?.safeParse({ row: 1, bed: 2 }).success,
  ]).toStrictEqual([false, false]);
});

test('it checks a deep form that names a type twice at each step', () => {
  const lists = Array.from({ length: 40 }).reduce<JsonObject>(
    (inner) => ({ type: ['array', 'array'], items: inner }),
    { type: 'object' },
  );

  const schema = toInputSchema({ type: 'object', properties: { beds: lists } });

  expect([
    schema?.safeParse({ beds: [[[]]] }).success,
    schema?.safeParse({ beds: [[7]] }).success,
  ]).toStrictEqual([true, false]);
});

test.each(['anyOf', 'oneOf', 'allOf'])(
  'it refuses an argument that the form forbids beside %s',
  (keyword) => {
    const schema = toInputSchema({
      type: 'object',
      properties: { row: {}, bed: {} },
      additionalProperties: false,
      [keyword]: [{ required: ['row'] }],
    });

    expect([
      schema?.safeParse({ row: 1 }).success,
      schema?.safeParse({ row: 1, force: true }).success,
    ]).toStrictEqual([true, false]);
  },
);

test.each([
  ['the keywords beside a reference', { row: 1 }, false],
  ['the reference', { row: 'one', bed: 'roses' }, false],
  ['nothing', { row: 1, bed: 'roses' }, true],
])(
  'it checks a reference and what stands beside it, for a call that breaks %s',
  (_name, spot, fits) => {
    const schema = toInputSchema({
      type: 'object',
      properties: {
        spot: {
          $ref: '#/$defs/spot',
          properties: { bed: { type: 'string' } },
          required: ['bed'],
          anyOf: [{ type: 'object' }],
        },
      },
      $defs: { spot: { type: 'object', properties: { row: { type: 'integer' } } } },
    });

    expect(schema?.safeParse({ spot }).success).toBe(fits);
  },
);

test('it checks the reference beside a choice that names no type', () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { $ref: '#/$defs/row', anyOf: [{ minimum: 1 }] } },
    $defs: { row: { type: 'integer' } },
  });

  expect(schema?.safeParse({ row: 'one' }).success).toBe(false);
});

test.each([
  ['fits', { row: 2, note: 'pear' }, true],
  ['misses', { row: 'two' }, false],
])(
  'it checks a call against a form whose arguments are behind a reference, when it %s',
  (_name, input, fits) => {
    const schema = toInputSchema({
      type: 'object',
      allOf: [{ $ref: '#/$defs/row' }],
      $defs: { row: { type: 'object', properties: { row: { type: 'integer' } } } },
    });

    expect(schema?.safeParse(input).success).toBe(fits);
  },
);
