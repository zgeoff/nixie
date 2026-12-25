import { expect, test } from 'bun:test';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { collectFormFaults } from './collect-form-faults.ts';

test.each<[string, JsonObject, JsonValue, JsonValue]>([
  ['a type', { type: 'string' }, 'pear', 7],
  ['a whole number', { type: 'integer' }, 2, 2.5],
  ['one of two types', { type: ['string', 'null'] }, null, false],
  ['a list and no object', { type: 'array' }, [], {}],
  ['an object and no list', { type: 'object' }, {}, []],
  ['an object and not nothing', { type: 'object' }, {}, null],
  ['words to choose from', { enum: ['pear', null] }, null, 'plum'],
  ['objects to choose from', { enum: [{ row: 1, bed: 2 }] }, { bed: 2, row: 1 }, { row: 1 }],
  ['one value beside its type', { type: 'string', const: 'pear' }, 'pear', 'plum'],
  ['nothing at all as the one value', { const: null }, null, 0],
  ['a choice beside a length', { enum: ['ab', 'abc'], minLength: 3 }, 'abc', 'ab'],
  ['a pattern with no type', { pattern: '^[a-z]+$' }, 'pear', 'UP 1'],
  ['a pattern, for a text alone', { pattern: '^[a-z]+$' }, 7, '7'],
  ['a pattern of any letter', { pattern: String.raw`^\p{L}+$` }, 'Rosé', 'Rosé 1'],
  ['a pattern that counts whole characters', { pattern: '^.$' }, '🌳', '🌳🌳'],
  ['a least length in whole characters', { minLength: 2 }, '🌳🌳', '🌳'],
  ['a greatest length in whole characters', { maxLength: 1 }, '🌳', '🌳🌳'],
  ['a least number', { minimum: 3 }, 3, 2],
  ['a greatest number', { maximum: 3 }, 3, 4],
  ['a number above another', { exclusiveMinimum: 3 }, 4, 3],
  ['a number below another', { exclusiveMaximum: 3 }, 2, 3],
  ['a step', { multipleOf: 0.1 }, 0.3, 0.35],
  ['a form for each entry', { items: { type: 'integer' } }, [1, 2], [1, 'two']],
  ['a form for each place', { prefixItems: [{ type: 'integer' }] }, [1, 'two'], ['one']],
  ['a form for each place, the older way', { items: [{ type: 'integer' }] }, [1, 'two'], ['one']],
  ['no entry past the first', { prefixItems: [{}], items: false }, [1], [1, 2]],
  ['a least count of entries', { minItems: 2 }, [1, 2], [1]],
  ['a greatest count of entries', { maxItems: 1 }, [1], [1, 2]],
  ['each entry once', { uniqueItems: true }, [{ row: 1 }, { row: 2 }], [{ row: 1 }, { row: 1 }]],
  ['a required field that nothing names', { required: ['row'] }, { row: null }, {}],
  [
    'a required field named like one of every object',
    { required: ['toString'] },
    { toString: 1 },
    {},
  ],
  ['a form for a field', { properties: { row: { type: 'integer' } } }, { row: 1 }, { row: 'x' }],
  [
    'no field but the named',
    { properties: { row: {} }, additionalProperties: false },
    {},
    { bed: 1 },
  ],
  [
    'no field named like one of every object',
    { properties: {}, additionalProperties: false },
    {},
    { constructor: 1 },
  ],
  [
    'a form for every other field',
    { additionalProperties: { type: 'integer' } },
    { row: 1 },
    { row: '' },
  ],
  ['a least count of fields', { minProperties: 1 }, { row: 1 }, {}],
  ['a greatest count of fields', { maxProperties: 1 }, { row: 1 }, { row: 1, bed: 2 }],
  ['all of two parts', { allOf: [{ minimum: 1 }, { maximum: 3 }] }, 2, 4],
  ['any of two parts', { anyOf: [{ type: 'string' }, { minimum: 3 }] }, 'pear', 2],
  ['exactly one of two parts', { oneOf: [{ minimum: 1 }, { maximum: 3 }] }, 4, 2],
  ['a choice beside allOf', { anyOf: [{ type: 'string' }], allOf: [{ minLength: 2 }] }, 'ab', 7],
  [
    'one of two required fields',
    { oneOf: [{ required: ['row'] }, { required: ['bed'] }] },
    { row: 1 },
    { tree: 1 },
  ],
  [
    'a reference beside a limit',
    { $ref: '#/$defs/row', maximum: 3, $defs: { row: { type: 'integer' } } },
    2,
    4,
  ],
  [
    'a reference that a limit stands beside',
    { $ref: '#/$defs/row', maximum: 3, $defs: { row: { type: 'integer' } } },
    2,
    1.5,
  ],
])('it takes what fits %s, and refuses what breaks it', (_name, form, fits, breaks) => {
  expect([
    collectFormFaults(fits, form).length,
    collectFormFaults(breaks, form).length,
  ]).toStrictEqual([0, 1]);
});

test.each([
  ['date', '2027-02-28', '2027-02-30'],
  ['time', '10:00:00+0100', '10:00'],
  ['date-time', '2027-03-14t10:00:00z', '2027-03-14'],
  ['duration', 'P3D', '3 days'],
  ['email', 'rose@garden.example', 'rose'],
  ['hostname', 'garden.example', 'garden example'],
  ['ipv4', '192.0.2.9', '192.0.2'],
  ['ipv6', '2001:db8::1', '192.0.2.9'],
  ['uri', 'https://garden.example/beds', 'beds'],
  ['uuid', '123e4567-e89b-12d3-a456-426614174000', '123e4567'],
])('it checks a text against the format %s', (format, fits, breaks) => {
  expect([
    collectFormFaults(fits, { format }).length,
    collectFormFaults(breaks, { format }).length,
  ]).toStrictEqual([0, 1]);
});

test('it takes any text for a format that it does not know', () => {
  expect(collectFormFaults('beds/3', { format: 'uri-reference' })).toStrictEqual([]);
});

test.each([
  ['anyOf', 1],
  ['oneOf', 2],
])('it reads no more choices of %s than settle the answer', (keyword, wanted) => {
  const reads = { count: 0 };

  const choice = new Proxy<JsonObject>(
    { type: 'integer' },
    {
      get: (form, key, receiver): unknown => {
        reads.count += key === 'type' ? 1 : 0;

        return Reflect.get(form, key, receiver);
      },
    },
  );

  collectFormFaults(3, { [keyword]: [choice] });

  const readsOfOne = reads.count;

  collectFormFaults(3, { [keyword]: [choice, choice, choice, choice] });

  expect(reads.count - readsOfOne).toBe(readsOfOne * wanted);
});

test('it says where each fault is', () => {
  const form = {
    type: 'object',
    properties: {
      beds: { type: 'array', items: { type: 'object', required: ['row'] } },
      depth: { type: 'integer', maximum: 30 },
    },
    additionalProperties: false,
  };

  expect(collectFormFaults({ beds: [{ row: 1 }, {}], depth: 40, force: true }, form)).toStrictEqual(
    [
      { path: ['beds', 1], message: 'must have the field row' },
      { path: ['depth'], message: 'must be 30 or less' },
      { path: ['force'], message: 'must not be there' },
    ],
  );
});
