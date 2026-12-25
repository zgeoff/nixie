import { expect, test } from 'bun:test';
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
])('it returns null for %s', (_name, form) => {
  expect(toInputSchema(form)).toBeNull();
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
