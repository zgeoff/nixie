import { expect, test } from 'bun:test';
import { z } from 'zod';
import { boundedText } from '../fields/bounded-text';
import { propertyCount } from '../fields/property-count';
import { requireKeys } from '../fields/require-keys';
import { uniqueItems } from '../fields/unique-items';
import { buildZodParser } from './build-zod-parser';
import { deriveJSONSchema } from './derive-json-schema';

function setupTest(schema: z.ZodType) {
  return { parse: buildZodParser(schema, deriveJSONSchema(schema, 'input')) };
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
    schema: boundedText({ maxLength: 2000 }),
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
    schema: boundedText({ minLength: 3 }),
    value: 'ab',
    errors: 'data/text must NOT have fewer than 3 characters',
  },
])('it says how far over the limit $name runs', (row) => {
  const ctx = setupTest(z.strictObject({ text: row.schema }));

  expect(ctx.parse({ text: row.value })).toStrictEqual({ isValid: false, errors: row.errors });
});

test('it counts a character outside the basic plane once', () => {
  const ctx = setupTest(z.strictObject({ text: boundedText({ maxLength: 2 }) }));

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
