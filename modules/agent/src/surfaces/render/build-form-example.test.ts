import { expect, test } from 'bun:test';
import { buildFormExample } from './build-form-example.ts';

test('it gives each required field a value of its type, and leaves out the rest', () => {
  const schema = {
    type: 'object',
    properties: {
      bed: { type: 'string', field: 'id' },
      startsAt: { type: 'integer', field: 'time' },
      rows: { type: 'integer', minimum: 2 },
      soil: { enum: ['clay', 'sand'] },
      isRaised: { type: 'boolean' },
      tags: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
      notes: { type: 'string' },
    },
    required: ['bed', 'startsAt', 'rows', 'soil', 'isRaised', 'tags'],
  };

  const example = buildFormExample(schema, { root: schema, followed: new Set() });

  expect(example).toStrictEqual({
    bed: '<ID>',
    startsAt: '2027-01-01T09:00',
    rows: 2,
    soil: 'clay',
    isRaised: true,
    tags: ['text'],
  });
});

test('it ends at a schema that holds itself', () => {
  const schema = {
    type: 'object',
    properties: { inner: { $ref: '#' } },
    required: ['inner'],
  };

  const example = buildFormExample(schema, { root: schema, followed: new Set() });

  expect(example).toStrictEqual({ inner: { inner: null } });
});

test('it keeps to the length of a text and the count of a list', () => {
  const schema = {
    type: 'object',
    properties: {
      code: { type: 'string', maxLength: 2 },
      tags: { type: 'array', minItems: 2, items: { type: 'string', minLength: 8 } },
    },
    required: ['code', 'tags'],
  };

  const example = buildFormExample(schema, { root: schema, followed: new Set() });

  expect(example).toStrictEqual({ code: 'te', tags: ['text tex', 'text tex'] });
});

test('it leaves a list that may hold nothing empty, and stops at a length no example needs', () => {
  const schema = {
    type: 'object',
    properties: {
      none: { type: 'array', maxItems: 0, items: { type: 'string' } },
      essay: { type: 'string', minLength: 1e12 },
    },
    required: ['none', 'essay'],
  };

  const example = buildFormExample(schema, { root: schema, followed: new Set() });

  expect(example).toStrictEqual({ none: [], essay: expect.stringMatching(/^text.{96}$/u) });
});
