import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dateTimeText } from '../fields/date-time-text';
import { wholeNumber } from '../fields/whole-number';
import { deriveJSONSchema } from './derive-json-schema';

test.each([
  {
    name: 'a nullable string with a limit as one list of types',
    shape: { name: z.string().max(5).nullable() },
    properties: { name: { type: ['string', 'null'], maxLength: 5 } },
  },
  {
    name: 'a whole number with no safe-integer bounds',
    shape: { count: wholeNumber().min(0) },
    properties: { count: { type: 'integer', minimum: 0 } },
  },
  {
    name: 'a date-time with its format and no pattern',
    shape: { since: dateTimeText() },
    properties: { since: { type: 'string', format: 'date-time' } },
  },
  {
    name: 'a map with no key type',
    shape: { tags: z.record(z.string(), z.number()) },
    properties: { tags: { type: 'object', additionalProperties: { type: 'number' } } },
  },
  {
    name: 'an array of anything with no items',
    shape: { rows: z.array(z.unknown()) },
    properties: { rows: { type: 'array' } },
  },
])('it writes $name', (row) => {
  const schema = z.strictObject(row.shape);

  expect(deriveJSONSchema(schema, 'input')['properties']).toStrictEqual(row.properties);
});

test('it leaves out the draft of the schema and keeps the descriptions and requirements', () => {
  const first = z.string().describe('the first');
  const second = z.string().exactOptional();
  const schema = z.strictObject({ first, second });

  expect(deriveJSONSchema(schema, 'input')).toStrictEqual({
    type: 'object',
    properties: { first: { type: 'string', description: 'the first' }, second: { type: 'string' } },
    required: ['first'],
    additionalProperties: false,
  });
});

test('it derives a schema once however often it is asked', () => {
  const schema = z.strictObject({ name: z.string() });

  expect(deriveJSONSchema(schema, 'input')).toBe(deriveJSONSchema(schema, 'input'));
});
