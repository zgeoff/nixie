import { expect, test } from 'bun:test';
import { buildToolSchema } from './build-tool-schema.ts';

test('it drops the bookkeeping zod writes and keeps everything the model reads', () => {
  const schema = buildToolSchema(
    {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        plantID: {
          type: 'string',
          field: 'id',
          subjectType: 'garden.plant',
          description: 'The plant.',
        },
        count: { type: 'integer', minimum: -9_007_199_254_740_991, maximum: 9_007_199_254_740_991 },
        rows: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['plantID'],
      additionalProperties: false,
    },
    'UTC',
  );

  expect(schema).toStrictEqual({
    type: 'object',
    properties: {
      plantID: { type: 'string', description: 'The plant.' },
      count: { type: 'integer' },
      rows: { type: 'integer', minimum: 1, maximum: 12 },
    },
    required: ['plantID'],
    additionalProperties: false,
  });
});

test("it drops a file field's rule and keeps its type and description", () => {
  const schema = buildToolSchema(
    {
      type: 'object',
      properties: {
        scan: {
          type: 'string',
          field: 'file',
          mediaTypes: ['image/*'],
          maxBytes: 5_000_000,
          isShown: true,
          description: 'The scan.',
        },
      },
    },
    'UTC',
  );

  expect(schema).toStrictEqual({
    type: 'object',
    properties: { scan: { type: 'string', description: 'The scan.' } },
  });
});

test('it turns a time field into text read in the zone, after its own description', () => {
  const schema = buildToolSchema(
    {
      type: 'object',
      properties: { at: { type: 'integer', field: 'time', description: 'When.' } },
    },
    'Europe/Paris',
  );

  expect(schema).toStrictEqual({
    type: 'object',
    properties: {
      at: {
        type: 'string',
        description:
          'When. Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in Europe/Paris, or with a UTC offset, such as 2027-01-01T09:00+00:00.',
      },
    },
  });
});

test("it keeps a field whose name is one of zod's bookkeeping keys", () => {
  const schema = buildToolSchema(
    {
      type: 'object',
      properties: { field: { type: 'string' }, subjectType: { type: 'string' } },
      required: ['field'],
    },
    'UTC',
  );

  expect(schema).toStrictEqual({
    type: 'object',
    properties: { field: { type: 'string' }, subjectType: { type: 'string' } },
    required: ['field'],
  });
});

test('it keeps null as a choice for a time field that may be null', () => {
  const schema = buildToolSchema(
    {
      type: 'object',
      properties: {
        at: {
          anyOf: [{ type: 'integer' }, { type: 'null' }],
          field: 'time',
          description: 'When.',
        },
      },
    },
    'UTC',
  );

  expect(schema).toStrictEqual({
    type: 'object',
    properties: {
      at: {
        anyOf: [{ type: 'string' }, { type: 'null' }],
        description:
          'When. Write it as an ISO 8601 date and time, such as 2027-01-01T09:00, read in UTC, or with a UTC offset, such as 2027-01-01T09:00+00:00.',
      },
    },
  });
});
