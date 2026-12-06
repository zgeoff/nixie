import { expect, test } from 'bun:test';
import { buildSchemaParser } from './build-schema-parser';

test('it accepts a value that matches the schema', () => {
  const parse = buildSchemaParser({
    type: 'object',
    properties: { pagesRead: { type: 'array', items: { type: 'string' } } },
    required: ['pagesRead'],
    additionalProperties: false,
  });

  expect(parse({ pagesRead: ['north'] })).toStrictEqual({ isValid: true });
});

test('it names a declared field and its rule when the value misses the schema', () => {
  const parse = buildSchemaParser({
    type: 'object',
    properties: { confidence: { type: 'string', enum: ['low', 'high'] } },
    required: ['confidence'],
    additionalProperties: false,
  });

  expect(parse({ confidence: 'middling' })).toStrictEqual({
    isValid: false,
    errors: 'data/confidence must be equal to one of the allowed values',
  });
});

test('it repeats neither a value nor a key that the call sent', () => {
  const marker = 'MARKER-7f3a';

  const parse = buildSchemaParser({
    type: 'object',
    properties: {
      pagesRead: { type: 'array', items: { type: 'string' } },
      tags: { type: 'object', additionalProperties: { type: 'number' } },
    },
    required: ['pagesRead', 'missing'],
    additionalProperties: false,
  });

  const check = parse({
    pagesRead: [marker],
    [marker]: marker,
    tags: { [marker]: marker },
  });

  expect(check.isValid).toBeFalse();
  expect(JSON.stringify(check)).not.toContain(marker);
});

test('it repeats no part of a key that the call sent, whatever characters the key holds', () => {
  const marker = 'MARKER-7f3a';

  const parse = buildSchemaParser({
    type: 'object',
    properties: { fields: { type: 'object', additionalProperties: { type: 'number' } } },
  });

  const check = parse({
    fields: { [`prefix ${marker}`]: 'bad', [`a, data/${marker} must`]: 'bad' },
  });

  expect(check.isValid).toBeFalse();
  expect(JSON.stringify(check)).not.toContain(marker);
  expect(JSON.stringify(check)).not.toContain('prefix');
});

test.each([
  {
    name: 'a string over maxLength',
    schema: { type: 'string', maxLength: 2000 },
    value: 'x'.repeat(2347),
    errors: 'data/text is 2,347 characters, 347 over the 2,000 limit',
  },
  {
    name: 'an array over maxItems',
    schema: { type: 'array', maxItems: 3 },
    value: [1, 2, 3, 4, 5],
    errors: 'data/text is 5 items, 2 over the 3 limit',
  },
])('it says how far over the limit $name runs', (row) => {
  const parse = buildSchemaParser({
    type: 'object',
    properties: { text: row.schema },
    required: ['text'],
  });

  expect(parse({ text: row.value })).toStrictEqual({ isValid: false, errors: row.errors });
});

test('it counts a character outside the basic plane once', () => {
  const parse = buildSchemaParser({
    type: 'object',
    properties: { text: { type: 'string', maxLength: 2 } },
  });

  expect(parse({ text: '😀😀😀' })).toStrictEqual({
    isValid: false,
    errors: 'data/text is 3 characters, 1 over the 2 limit',
  });
});

test('it ignores a format that it does not know without logging a warning', () => {
  const warnings: unknown[][] = [];
  const original = console.warn;

  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };

  try {
    const parse = buildSchemaParser({
      type: 'object',
      properties: {
        path: { type: 'string', format: 'starts_with' },
        examples: { type: 'string', format: 'ends_with' },
        count: { type: 'integer' },
      },
      required: ['path'],
    });

    expect(parse({ path: 'anything', count: 2 })).toStrictEqual({ isValid: true });

    expect(parse({ path: 'anything', count: 'two' })).toStrictEqual({
      isValid: false,
      errors: 'data/count must be integer',
    });
  } finally {
    console.warn = original;
  }

  expect(warnings).toStrictEqual([]);
});

test.each([
  {
    name: 'a missing required field',
    schema: { type: 'object', properties: { tide: { type: 'string' } }, required: ['tide'] },
    value: {},
    errors: "data must have required property 'tide'",
  },
  {
    name: 'a value of the wrong type among several',
    schema: { type: 'object', properties: { tide: { type: ['string', 'null'] } } },
    value: { tide: 4 },
    errors: 'data/tide must be string,null',
  },
  {
    name: 'a field that the schema refuses',
    schema: {
      type: 'object',
      properties: { tide: { type: 'string' } },
      additionalProperties: false,
    },
    value: { tide: 'low', berth: 4 },
    errors: 'data must NOT have additional properties',
  },
  {
    name: 'an extra field whose value misses the schema for extras',
    schema: { type: 'object', additionalProperties: { type: 'number' } },
    value: { berth: 'north' },
    errors: 'data/* must be number',
  },
  {
    name: 'a value below the minimum',
    schema: { type: 'object', properties: { tide: { type: 'integer', minimum: 2 } } },
    value: { tide: 1 },
    errors: 'data/tide must be >= 2',
  },
  {
    name: 'a value that a referenced schema refuses',
    schema: {
      type: 'object',
      $defs: { count: { type: 'integer' } },
      properties: { tide: { $ref: '#/$defs/count' } },
    },
    value: { tide: 'high' },
    errors: 'data/tide must be integer',
  },
  {
    name: 'a value that matches no schema of an anyOf',
    schema: {
      type: 'object',
      properties: { tide: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
    },
    value: { tide: 4 },
    errors:
      'data/tide must be string, data/tide must be null, data/tide must match a schema in anyOf',
  },
  {
    name: 'a key that the name schema refuses',
    schema: { type: 'object', propertyNames: { pattern: '^a' } },
    value: { berth: 1 },
    errors: 'data has a key name that is invalid',
  },
  {
    name: 'every field that fails, not only the first',
    schema: {
      type: 'object',
      properties: { tide: { type: 'string' }, berth: { type: 'number' } },
    },
    value: { tide: 1, berth: 'x' },
    errors: 'data/tide must be string, data/berth must be number',
  },
])('it words $name as the model has always read it', (row) => {
  const parse = buildSchemaParser(row.schema);

  expect(parse(row.value)).toStrictEqual({ isValid: false, errors: row.errors });
});

test('it checks two schemas that carry the same id without a clash', () => {
  const schema = { $id: 'https://example.test/tide', type: 'object', required: ['tide'] };
  const first = buildSchemaParser(schema);
  const second = buildSchemaParser({ ...schema });

  expect([first({ tide: 1 }), second({})]).toStrictEqual([
    { isValid: true },
    { isValid: false, errors: "data must have required property 'tide'" },
  ]);
});

test('it throws on the first parse, not when it is built, for a schema that cannot resolve', () => {
  const parse = buildSchemaParser({
    type: 'object',
    properties: { tide: { $ref: '#/$defs/missing' } },
  });

  expect(() => parse({ tide: 1 })).toThrow('Unresolved $ref');
});
