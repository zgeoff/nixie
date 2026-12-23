import { expect, test } from 'bun:test';
import { collectFieldSlots } from './collect-field-slots.ts';

test('it finds the marked values in fields, lists and unions, with their paths', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const slots = collectFieldSlots(
    {
      type: 'object',
      properties: {
        plantID,
        others: { type: 'array', items: plantID },
        parent: { anyOf: [plantID, { type: 'null' }] },
        name: { type: 'string' },
      },
    },
    { plantID: 'p1', others: ['p2', 'p3'], parent: 'p4', name: 'Basil' },
    'id',
  );

  expect(slots.map((slot) => [slot.path, slot.value])).toStrictEqual([
    [['plantID'], 'p1'],
    [['others', 0], 'p2'],
    [['others', 1], 'p3'],
    [['parent'], 'p4'],
  ]);
});

test('it finds nothing in a field left out or null', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const slots = collectFieldSlots(
    { type: 'object', properties: { plantID, parent: { anyOf: [plantID, { type: 'null' }] } } },
    { parent: null },
    'id',
  );

  expect(slots).toStrictEqual([]);
});

test('it finds marked values in tagged unions, records and tuples', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const slots = collectFieldSlots(
    {
      type: 'object',
      properties: {
        pick: {
          oneOf: [
            { type: 'object', properties: { kind: { const: 'one' }, plantID } },
            { type: 'object', properties: { kind: { const: 'none' } } },
          ],
        },
        byBed: { type: 'object', additionalProperties: plantID },
        pair: { type: 'array', prefixItems: [plantID, { type: 'string' }], items: false },
      },
    },
    { pick: { kind: 'one', plantID: 'p1' }, byBed: { north: 'p2' }, pair: ['p3', 'Basil'] },
    'id',
  );

  expect(slots.map((slot) => [slot.path, slot.value])).toStrictEqual([
    [['pick', 'plantID'], 'p1'],
    [['byBed', 'north'], 'p2'],
    [['pair', 0], 'p3'],
  ]);
});

test.each([
  [
    'an ID that either branch may name',
    {
      anyOf: [
        { type: 'string', field: 'id', subjectType: 'garden.plant' },
        { type: 'string', field: 'id', subjectType: 'garden.bed' },
      ],
    },
    'b1',
    [{ path: [], value: 'b1', subjectTypes: ['garden.plant', 'garden.bed'] }],
  ],
  [
    'a field that only the branch the value does not match marks',
    {
      oneOf: [
        {
          type: 'object',
          properties: { kind: { const: 'text' }, when: { type: 'string' } },
          required: ['kind'],
        },
        {
          type: 'object',
          properties: {
            kind: { const: 'time' },
            when: { type: 'integer', field: 'id', subjectType: 'garden.plant' },
          },
          required: ['kind'],
        },
      ],
    },
    { kind: 'text', when: 'after lunch' },
    [],
  ],
  [
    'a value that a marked and an unmarked branch both match',
    { anyOf: [{ type: 'string' }, { type: 'string', field: 'id', subjectType: 'garden.plant' }] },
    'p1',
    [],
  ],
  [
    'a value that a marked branch and then an unmarked one both match',
    { anyOf: [{ type: 'string', field: 'id', subjectType: 'garden.plant' }, { type: 'string' }] },
    'p1',
    [],
  ],
  [
    'a value that matches no branch',
    {
      anyOf: [
        { type: 'integer' },
        {
          type: 'object',
          properties: { plantID: { type: 'string', field: 'id', subjectType: 'garden.plant' } },
        },
      ],
    },
    'p1',
    [],
  ],
])('it walks a union by the branches the value matches: %s', (_, schema, value, slots) => {
  expect(collectFieldSlots(schema, value, 'id')).toStrictEqual(slots);
});

test('it takes a value any matching union branch marks, when the walk asks for any branch', () => {
  const text = { type: 'string' };
  const outside = { type: 'string', field: 'outside-text' };

  const slots = collectFieldSlots(
    {
      anyOf: [
        { type: 'object', properties: { body: outside } },
        { type: 'object', properties: { body: text } },
      ],
    },
    { body: 'Water at dusk' },
    'outside-text',
    'any-branch',
  );

  expect(slots).toStrictEqual([{ path: ['body'], value: 'Water at dusk', subjectTypes: [] }]);
});

test('it leaves a value one matching union branch does not mark, when every branch must', () => {
  const text = { type: 'string' };
  const outside = { type: 'string', field: 'outside-text' };

  const slots = collectFieldSlots(
    {
      anyOf: [
        { type: 'object', properties: { body: outside } },
        { type: 'object', properties: { body: text } },
      ],
    },
    { body: 'Water at dusk' },
    'outside-text',
  );

  expect(slots).toStrictEqual([]);
});

test('it skips a union branch whose reference the value does not fit', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const bed = {
    type: 'object',
    properties: { bedName: { type: 'string' } },
    required: ['bedName'],
  };

  const slots = collectFieldSlots(
    {
      $defs: { bed },
      anyOf: [{ $ref: '#/$defs/bed' }, { type: 'object', properties: { plantID } }],
    },
    { plantID: 'p1' },
    'id',
  );

  expect(slots).toStrictEqual([{ path: ['plantID'], value: 'p1', subjectTypes: ['garden.plant'] }]);
});

test('it finds a marked value under a reference to the root', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const slots = collectFieldSlots(
    { type: 'object', properties: { plantID, parent: { $ref: '#' } } },
    { plantID: 'p1', parent: { plantID: 'p2' } },
    'id',
  );

  expect(slots.map((slot) => [slot.path, slot.value])).toStrictEqual([
    [['plantID'], 'p1'],
    [['parent', 'plantID'], 'p2'],
  ]);
});

test('it finds a marked value under a key that every object has', () => {
  const plantID = { type: 'string', field: 'id', subjectType: 'garden.plant' };

  const slots = collectFieldSlots(
    { type: 'object', properties: {}, additionalProperties: plantID },
    { constructor: 'p1' },
    'id',
  );

  expect(slots.map((slot) => slot.path)).toStrictEqual([['constructor']]);
});

test('it walks a schema that reaches one part by many ways once', () => {
  const parts = Array.from({ length: 40 }, (_, index) => {
    const next = { $ref: `#/$defs/part${String(index + 1)}` };

    return [`part${String(index)}`, { anyOf: [next, next], allOf: [next, next] }] as const;
  });

  const schema = {
    $ref: '#/$defs/part0',
    $defs: { ...Object.fromEntries(parts), part40: { type: 'string', field: 'outside-text' } },
  };

  expect(collectFieldSlots(schema, 'fern', 'outside-text', 'any-branch')).toStrictEqual([
    { path: [], value: 'fern', subjectTypes: [] },
  ]);
});
