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

test('it reads one schema once however many parsers check values against it', () => {
  const reads = { count: 0 };

  const schema = new Proxy(
    { type: 'object', properties: { tide: { type: 'number' } } },
    {
      ownKeys: (target) => {
        reads.count += 1;

        return Reflect.ownKeys(target);
      },
    },
  );

  buildSchemaParser(schema)({ tide: 1 });

  const readsOfFirstParser = reads.count;

  buildSchemaParser(schema)({ tide: 2 });
  buildSchemaParser(schema)({ tide: 3 });

  expect(reads.count).toBe(readsOfFirstParser);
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

test.each([
  {
    name: 'a format named like an inherited property of an object',
    schema: { type: 'string', format: 'hasOwnProperty' },
    value: 'plum',
  },
  {
    name: 'a date-time whose offset has no colon',
    schema: { type: 'string', format: 'date-time' },
    value: '2026-01-01T10:00:00+0000',
  },
  {
    name: 'null for a nullable type',
    schema: { type: 'string', nullable: true },
    value: null,
  },
  {
    name: 'a reference through $dynamicRef to a $dynamicAnchor',
    schema: {
      type: 'object',
      $dynamicAnchor: 'node',
      properties: { child: { $dynamicRef: '#node' } },
    },
    value: { child: { child: {} } },
  },
  {
    name: 'an annotation that holds a reference to nowhere',
    schema: { type: 'string', 'x-note': { $ref: '#/$defs/missing' } },
    value: 'plum',
  },
])('it accepts $name', (row) => {
  expect(buildSchemaParser(row.schema)(row.value)).toStrictEqual({ isValid: true });
});

test('it refuses a string child under a $dynamicRef to an object schema', () => {
  const parse = buildSchemaParser({
    type: 'object',
    $dynamicAnchor: 'node',
    properties: { child: { $dynamicRef: '#node' } },
  });

  expect(parse({ child: 'plum' })).toStrictEqual({
    isValid: false,
    errors: 'data/child must be object',
  });
});

test.each([
  { name: 'a pattern that is not a regular expression', schema: { type: 'string', pattern: '[' } },
  { name: 'a pattern that is not a string', schema: { type: 'string', pattern: 123 } },
  { name: 'a length limit that is not a number', schema: { type: 'string', minLength: '2' } },
  { name: 'a type that no value has', schema: { type: 'sentence' } },
  { name: 'nullable without a type', schema: { nullable: true } },
  {
    name: 'a $dynamicRef that is not a string, beside a $ref',
    schema: { $ref: '#', $dynamicRef: 123 },
  },
  { name: 'a $dynamicAnchor that is not a string', schema: { type: 'string', $dynamicAnchor: 5 } },
  { name: 'a $recursiveRef that is not a string', schema: { $recursiveRef: 5 } },
  { name: 'a $recursiveAnchor that is not a boolean', schema: { $recursiveAnchor: 'yes' } },
  { name: 'a $ref that is not a string', schema: { $ref: 5 } },
  { name: 'an $anchor that is not a string', schema: { type: 'string', $anchor: true } },
])('it throws on the first parse for $name, in an optional field too', (row) => {
  const parse = buildSchemaParser({ type: 'object', properties: { plum: row.schema } });

  expect(() => parse({})).toThrow();
});

test('it builds a second parser from one reference node under another root id', () => {
  const entry = { $ref: '#/$defs/entry' };
  const defs = { entry: { type: 'string' } };

  const first = buildSchemaParser({
    $id: 'https://example.test/one',
    $defs: defs,
    properties: { tide: entry },
  });

  const second = buildSchemaParser({
    $id: 'https://example.test/two',
    $defs: defs,
    properties: { tide: entry },
  });

  expect([first({ tide: 'plum' }), second({ tide: 4 })]).toStrictEqual([
    { isValid: true },
    { isValid: false, errors: 'data/tide must be string' },
  ]);
});

test('it refuses a child that breaks the $ref of a schema that also holds a $dynamicRef', () => {
  const parse = buildSchemaParser({
    type: 'object',
    $defs: { name: { type: 'string' } },
    $dynamicAnchor: 'node',
    properties: { child: { $ref: '#/$defs/name', $dynamicRef: '#node' } },
  });

  expect(parse({ child: {} })).toStrictEqual({
    isValid: false,
    errors: 'data/child must be string',
  });
});

test.each([
  {
    name: 'a declared field named $ref, with a pattern',
    schema: { type: 'object', properties: { $ref: { type: 'string', pattern: '^a' } } },
    value: { $ref: 'b' },
    errors: 'data/$ref must match pattern "^a"',
  },
  {
    name: 'a declared field with a space, over its length limit',
    schema: { type: 'object', properties: { 'book title': { type: 'string', maxLength: 2 } } },
    value: { 'book title': 'plum' },
    errors: 'data/book title is 4 characters, 2 over the 2 limit',
  },
  {
    name: 'a missing property with a space',
    schema: { type: 'object', required: ['plum tree'] },
    value: {},
    errors: "data must have required property 'plum tree'",
  },
  {
    name: 'a missing property with a quote',
    schema: { type: 'object', required: ['plum"tree'] },
    value: {},
    errors: "data must have required property 'plum\"tree'",
  },
  {
    name: 'a oneOf that two schemas accept',
    schema: { oneOf: [{ type: 'string' }, { minLength: 1 }, { type: 'number' }] },
    value: 'ab',
    errors: 'data must match exactly one schema in oneOf',
  },
  {
    name: 'too few matches for minContains',
    schema: { type: 'array', contains: { type: 'string' }, minContains: 2 },
    value: ['a'],
    errors: 'data must contain at least 2 valid item(s)',
  },
  {
    name: 'too many matches for maxContains',
    schema: { type: 'array', contains: { type: 'string' }, maxContains: 1 },
    value: ['a', 'b'],
    errors: 'data must contain at least 1 and no more than 1 valid item(s)',
  },
  {
    name: 'a pattern',
    schema: { type: 'string', pattern: '^a' },
    value: 'b',
    errors: 'data must match pattern "^a"',
  },
  {
    name: 'a dependentRequired property',
    schema: { dependentRequired: { tide: ['berth'] } },
    value: { tide: 1 },
    errors: 'data must have property berth when property tide is present',
  },
  {
    name: 'a duplicate item',
    schema: { type: 'array', uniqueItems: true },
    value: [1, 1],
    errors: 'data must NOT have duplicate items (items ## 0 and 1 are identical)',
  },
  {
    name: 'an if schema whose else branch fails',
    schema: { if: { type: 'string' }, else: { type: 'number' } },
    value: true,
    errors: 'data must be number, data must match "else" schema',
  },
])('it words $name as the model has always read it', (row) => {
  expect(buildSchemaParser(row.schema)(row.value)).toStrictEqual({
    isValid: false,
    errors: row.errors,
  });
});
