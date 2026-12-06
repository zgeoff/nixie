import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dateTimeText } from '../fields/date-time-text';
import { propertyCount } from '../fields/property-count';
import { requireKeys } from '../fields/require-keys';
import { trueOnly } from '../fields/true-only';
import { uniqueItems } from '../fields/unique-items';
import { wholeNumber } from '../fields/whole-number';
import { buildSchemaParser } from './build-schema-parser';
import { buildZodParser } from './build-zod-parser';
import { deriveJSONSchema } from './derive-json-schema';

function setupTest(schema: z.ZodType) {
  const jsonSchema = deriveJSONSchema(schema, 'input');

  return {
    parse: buildZodParser((value) => schema.safeParse(value), jsonSchema),
    checkJSON: buildSchemaParser(jsonSchema),
  };
}

test('it accepts a value that matches the schema', () => {
  const pagesRead = z.array(z.string());
  const ctx = setupTest(z.strictObject({ pagesRead }));

  expect(ctx.parse({ pagesRead: ['north'] })).toStrictEqual({ isValid: true });
});

test('it names a declared field and its rule when the value misses the schema', () => {
  const confidence = z.enum(['low', 'high']);
  const ctx = setupTest(z.strictObject({ confidence }));

  expect(ctx.parse({ confidence: 'middling' })).toStrictEqual({
    isValid: false,
    errors: 'data/confidence must be equal to one of the allowed values',
  });
});

test('it names a required field that the value leaves out', () => {
  const confidence = z.enum(['low', 'high']);
  const ctx = setupTest(z.strictObject({ confidence, note: z.string() }));

  expect(ctx.parse({ note: 'x' })).toStrictEqual({
    isValid: false,
    errors: "data must have required property 'confidence'",
  });
});

test('it repeats neither a value nor a key that the call sent', () => {
  const marker = 'MARKER-7f3a';
  const pagesRead = z.array(z.string());
  const tags = z.record(z.string(), z.number());
  const ctx = setupTest(z.strictObject({ pagesRead, tags }));
  const check = ctx.parse({ pagesRead: [marker], [marker]: marker, tags: { [marker]: marker } });

  expect(check.isValid).toBeFalse();
  expect(JSON.stringify(check)).not.toContain(marker);
});

test.each([
  {
    name: 'a string over its limit',
    schema: z.string().max(2000),
    value: 'x'.repeat(2347),
    errors: 'data/text is 2,347 characters, 347 over the 2,000 limit',
  },
  {
    name: 'an array over its limit',
    schema: z.array(z.number()).max(3),
    value: [1, 2, 3, 4, 5],
    errors: 'data/text is 5 items, 2 over the 3 limit',
  },
  {
    name: 'a string under its limit',
    schema: z.string().min(3),
    value: 'ab',
    errors: 'data/text must NOT have fewer than 3 characters',
  },
])('it says how far over the limit $name runs', (row) => {
  const ctx = setupTest(z.strictObject({ text: row.schema }));

  expect(ctx.parse({ text: row.value })).toStrictEqual({ isValid: false, errors: row.errors });
});

test('it counts a character outside the basic plane once', () => {
  const ctx = setupTest(z.strictObject({ text: z.string().max(2) }));

  expect(ctx.parse({ text: '😀😀' })).toStrictEqual({ isValid: true });

  expect(ctx.parse({ text: '😀😀😀' })).toStrictEqual({
    isValid: false,
    errors: 'data/text is 3 characters, 1 over the 2 limit',
  });
});

test('it says a nullable field takes both of its types', () => {
  const next = z.string().nullable();
  const ctx = setupTest(z.strictObject({ next }));

  expect(ctx.parse({ next: 7 })).toStrictEqual({
    isValid: false,
    errors: 'data/next must be string,null',
  });
});

test('it says a key that the schema does not declare is not allowed', () => {
  const ctx = setupTest(z.strictObject({ name: z.string() }));

  expect(ctx.parse({ name: 'x', extra: 1 })).toStrictEqual({
    isValid: false,
    errors: 'data must NOT have additional properties',
  });
});

test('it says a key of a map is invalid', () => {
  const fields = z.record(z.string().max(3), z.number());
  const ctx = setupTest(z.strictObject({ fields }));

  expect(ctx.parse({ fields: { abcd: 1 } })).toStrictEqual({
    isValid: false,
    errors: 'data/fields has a key name that is invalid',
  });
});

test('it says which items of an array repeat', () => {
  const wake = uniqueItems(z.array(z.string()));
  const ctx = setupTest(z.strictObject({ wake }));

  expect(ctx.parse({ wake: ['first', 'second', 'first'] })).toStrictEqual({
    isValid: false,
    errors: 'data/wake must NOT have duplicate items (items ## 0 and 2 are identical)',
  });
});

test('it says an object must hold exactly one of its keys', () => {
  const text = z.string().exactOptional();
  const keys = z.string().exactOptional();
  const ctx = setupTest(requireKeys(z.strictObject({ text, keys }), 'oneOf', ['text', 'keys']));

  expect(ctx.parse({ text: 'a', keys: 'b' })).toStrictEqual({
    isValid: false,
    errors: 'data must match exactly one schema in oneOf',
  });
});

test('it says an object holds too many properties', () => {
  const ctx = setupTest(propertyCount(z.looseObject({}), { max: 1 }));

  expect(ctx.parse({ first: 1, second: 2 })).toStrictEqual({
    isValid: false,
    errors: 'data must NOT have more than 1 properties',
  });
});

test('it says a number is under its minimum', () => {
  const ctx = setupTest(z.strictObject({ page: z.int().min(1) }));

  expect(ctx.parse({ page: 0 })).toStrictEqual({
    isValid: false,
    errors: 'data/page must be >= 1',
  });
});

test('it says a string misses its pattern', () => {
  const ctx = setupTest(z.strictObject({ id: z.string().regex(/^k[0-9]+$/u) }));

  expect(ctx.parse({ id: 'x' })).toStrictEqual({
    isValid: false,
    errors: 'data/id must match pattern "^k[0-9]+$"',
  });
});

test('it names the type and the allowed values when a value of the wrong type meets a flag that only takes true', () => {
  const ctx = setupTest(z.strictObject({ topics: trueOnly() }));

  expect(ctx.parse({ topics: 1 })).toStrictEqual({
    isValid: false,
    errors: 'data/topics must be boolean, data/topics must be equal to one of the allowed values',
  });
});

test('it keeps the pattern and the constant of a field inside a branch of a oneOf', () => {
  const branch = z.strictObject({ id: z.string().regex(/^k/u), kind: z.literal('a') });
  const pick = z.xor([branch, z.string()]);
  const ctx = setupTest(z.strictObject({ pick }));

  expect(ctx.parse({ pick: { id: 'x', kind: 'b' } })).toStrictEqual({
    isValid: false,
    errors:
      'data/pick/id must match pattern "^k", data/pick/kind must be equal to constant, ' +
      'data/pick must be string, data/pick must match exactly one schema in oneOf',
  });
});

test('it keeps the pattern and the constant of a field inside a branch of an anyOf', () => {
  const branch = z.strictObject({ id: z.string().regex(/^k/u), kind: z.literal('a') });
  const pick = z.union([branch, z.string()]);
  const ctx = setupTest(z.strictObject({ pick }));

  expect(ctx.parse({ pick: { id: 'x', kind: 'b' } })).toStrictEqual({
    isValid: false,
    errors:
      'data/pick/id must match pattern "^k", data/pick/kind must be equal to constant, ' +
      'data/pick must be string, data/pick must match a schema in anyOf',
  });
});

test('it keeps the pattern of a field inside the one branch of an anyOf that an item could match', () => {
  const branch = z.strictObject({ id: z.string().regex(/^k/u) });
  const items = z.array(z.union([branch, z.number()]));
  const ctx = setupTest(z.strictObject({ items }));

  expect(ctx.parse({ items: [1, { id: 'x' }] })).toStrictEqual({
    isValid: false,
    errors: 'data/items/1/id must match pattern "^k"',
  });
});

test('it names the pattern of the branch whose tag the value carries', () => {
  const first = z.strictObject({ kind: z.literal('a'), id: z.string().regex(/^a/u) });
  const second = z.strictObject({ kind: z.literal('b'), id: z.string().regex(/^b/u) });
  const ctx = setupTest(z.strictObject({ pick: z.union([first, second]) }));

  expect(ctx.parse({ pick: { kind: 'b', id: 'x' } })).toStrictEqual({
    isValid: false,
    errors: 'data/pick/id must match pattern "^b"',
  });
});

test('it keeps the constant of a field inside a nullable object', () => {
  const pick = z.strictObject({ kind: z.literal('a') }).nullable();
  const ctx = setupTest(z.strictObject({ pick }));

  expect(ctx.parse({ pick: { kind: 'b' } })).toStrictEqual({
    isValid: false,
    errors: 'data/pick/kind must be equal to constant',
  });
});

test.each([
  { name: 'a whole number past the safe-integer bound', value: 9_007_199_254_740_992 },
  { name: 'a negative whole number', value: -3 },
  { name: 'a fraction', value: 1.5 },
  { name: 'a text', value: '3' },
])('it takes or refuses $name as the JSON Schema checker does', (row) => {
  const ctx = setupTest(z.strictObject({ version: wholeNumber() }));

  expect(ctx.parse({ version: row.value }).isValid).toBe(
    ctx.checkJSON({ version: row.value }).isValid,
  );
});

test.each([
  { text: '2026-12-01T00:00:00Z' },
  { text: '2026-12-01t00:00:00z' },
  { text: '2026-12-01 00:00:00Z' },
  { text: '2026-12-01T00:00:00+05' },
  { text: '2026-12-01T00:00:00+0530' },
  { text: '2026-12-01T00:00:00.25-02:00' },
  { text: '2026-12-31T23:59:60Z' },
  { text: '2026-12-01\t00:00:00Z' },
  { text: '2026-12-01T24:59:00+01:00' },
  { text: '2026-12-01T10:60:00Z' },
  { text: '2026-12-01T00:00:00' },
  { text: '2026-12-01' },
  { text: '2026-13-01T00:00:00Z' },
])('it takes or refuses the date-time $text as the JSON Schema checker does', (row) => {
  const ctx = setupTest(z.strictObject({ since: dateTimeText() }));

  expect(ctx.parse({ since: row.text }).isValid).toBe(ctx.checkJSON({ since: row.text }).isValid);
});
