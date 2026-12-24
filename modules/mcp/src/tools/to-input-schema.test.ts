import { expect, test } from 'bun:test';
import { z } from 'zod';
import { toInputSchema } from './to-input-schema.ts';

test('it checks a call against the form, and shows the form with no room for other arguments', () => {
  const form = {
    type: 'object',
    properties: { row: { type: 'integer', minimum: 1 }, name: { type: 'string', pattern: '^p' } },
    required: ['row'],
  };

  const schema = toInputSchema(form);

  expect({
    fits: schema?.safeParse({ row: 2 }).success,
    misses: schema?.safeParse({ row: 0 }).success,
    shown: schema === null ? null : z.toJSONSchema(schema),
  }).toStrictEqual({
    fits: true,
    misses: false,
    shown: expect.objectContaining({ ...form, additionalProperties: false }),
  });
});

test("it leaves a server's pattern for the server to check, because one can keep nixie busy for good", () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { name: { type: 'string', pattern: '^(a+)+$' } },
  });

  expect(schema?.safeParse({ name: `${'a'.repeat(60)}!` }).success).toBe(true);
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
    'a form whose arguments are behind a reference',
    { type: 'object', $ref: '#/$defs/row', $defs: { row: { properties: {} } } },
  ],
  [
    'a form with a branch behind a reference',
    { type: 'object', allOf: [{ $ref: '#/$defs/row' }], $defs: { row: { properties: {} } } },
  ],
  [
    'a form that points at a part it does not have',
    { type: 'object', properties: { row: { $ref: '#/$defs/row' } } },
  ],
  [
    'a form with a type that does not exist',
    { type: 'object', properties: { row: { type: 'tree' } } },
  ],
])('it returns null for %s', (_name, form) => {
  expect(toInputSchema(form)).toBeNull();
});

test.each([
  ['an argument that the form names', { row: 2 }, true],
  ['an argument that a branch of the form names', { depth: 2 }, true],
  ['one that the form names nowhere', { row: 2, note: 'pear' }, false],
])('it answers whether a call may hold %s', (_name, input, fits) => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { type: 'integer' } },
    anyOf: [{ properties: { depth: { type: 'integer' } } }, { required: ['row'] }],
  });

  expect(schema?.safeParse(input).success).toBe(fits);
});

test.each([
  ['any other argument', true],
  ['any other argument of one form', { type: 'string' }],
])('it refuses an argument that a form with room for %s does not name', (_name, other) => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { type: 'integer' } },
    additionalProperties: other,
  });

  expect({
    named: schema?.safeParse({ row: 2 }).success,
    unnamed: schema?.safeParse({ row: 2, note: 'pear' }).success,
    shown: schema === null ? null : z.toJSONSchema(schema)['additionalProperties'],
  }).toStrictEqual({ named: true, unnamed: false, shown: false });
});

test('it shows no closed form when a branch names an argument, because the form would then refuse it', () => {
  const schema = toInputSchema({
    type: 'object',
    properties: { row: { type: 'integer' } },
    anyOf: [{ properties: { depth: { type: 'integer' } } }],
    additionalProperties: true,
  });

  const shown = schema === null ? null : z.toJSONSchema(schema);

  expect([shown?.['type'], shown?.['additionalProperties']]).toStrictEqual(['object', undefined]);
});
