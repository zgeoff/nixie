import { expect, test } from 'bun:test';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { buildFormChecker } from './build-form-checker.ts';

test.each<[string, JsonObject, JsonValue, JsonValue]>([
  ['a type', { type: 'string' }, 'pear', 7],
  ['a whole number', { type: 'integer' }, 2, 2.5],
  ['one of two types', { type: ['string', 'null'] }, null, false],
  ['a type or null', { type: 'string', nullable: true }, null, 7],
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
  ['no entry past the first, the older way', { items: [{}], additionalItems: false }, [1], [1, 2]],
  ['a least count of entries', { minItems: 2 }, [1, 2], [1]],
  ['a greatest count of entries', { maxItems: 1 }, [1], [1, 2]],
  ['each entry once', { uniqueItems: true }, [{ row: 1 }, { row: 2 }], [{ row: 1 }, { row: 1 }]],
  ['an entry of one form', { contains: { type: 'string' } }, [1, 'two'], [1]],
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
  [
    'a form for fields by their names',
    { patternProperties: { '^row': { type: 'integer' } } },
    { row1: 1, bed: 'x' },
    { row1: 'x' },
  ],
  ['a form for the names of fields', { propertyNames: { maxLength: 3 } }, { row: 1 }, { rows: 1 }],
  ['a least count of fields', { minProperties: 1 }, { row: 1 }, {}],
  ['a greatest count of fields', { maxProperties: 1 }, { row: 1 }, { row: 1, bed: 2 }],
  ['a field that needs another', { dependentRequired: { row: ['bed'] } }, { bed: 1 }, { row: 1 }],
  [
    'a field that needs another, the older way',
    { dependencies: { row: ['bed'] } },
    { bed: 1 },
    { row: 1 },
  ],
  [
    'a form for all when a field is there',
    { dependentSchemas: { row: { required: ['bed'] } } },
    { row: 1, bed: 2 },
    { row: 1 },
  ],
  ['anything but one form', { not: { type: 'string' } }, 7, 'pear'],
  ['a form that depends on another', { if: { type: 'string' }, else: { minimum: 3 } }, 'a', 2],
  ['all of two parts', { allOf: [{ minimum: 1 }, { maximum: 3 }] }, 2, 4],
  ['any of two parts', { anyOf: [{ type: 'string' }, { minimum: 3 }] }, 'pear', 2],
  ['exactly one of two parts', { oneOf: [{ minimum: 1 }, { maximum: 3 }] }, 4, 2],
  ['a choice beside allOf', { anyOf: [{ type: 'string' }], allOf: [{ minLength: 2 }] }, 'ab', 7],
  [
    'a field that no part names',
    { allOf: [{ properties: { row: {} } }], unevaluatedProperties: false },
    { row: 1 },
    { bed: 1 },
  ],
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
  [
    'a reference to a named part',
    { $ref: '#row', $defs: { row: { $anchor: 'row', type: 'integer' } } },
    2,
    'two',
  ],
  [
    'a form that holds itself',
    { type: 'object', properties: { bed: { $ref: '#' } }, additionalProperties: false },
    { bed: { bed: {} } },
    { bed: { bed: { row: 1 } } },
  ],
  [
    'a form that holds itself by a dynamic name',
    { type: 'object', $dynamicAnchor: 'node', properties: { bed: { $dynamicRef: '#node' } } },
    { bed: { bed: {} } },
    { bed: 'plum' },
  ],
  [
    'a plain and a dynamic reference in one part',
    {
      $dynamicAnchor: 'node',
      type: ['object', 'string'],
      $defs: { name: { type: 'string' } },
      properties: { bed: { $ref: '#/$defs/name', $dynamicRef: '#node' } },
    },
    { bed: 'plum' },
    { bed: {} },
  ],
])('it takes what fits %s, and refuses what breaks it', (_name, form, fits, breaks) => {
  const checker = buildFormChecker(form);

  expect({
    fits: [checker?.isFitting(fits), checker?.collectFaults(fits)],
    breaks: [checker?.isFitting(breaks), checker?.collectFaults(breaks).length],
  }).toStrictEqual({ fits: [true, []], breaks: [false, expect.toBePositive()] });
});

test.each([
  ['date', '2027-02-28', '2027-02-30'],
  ['time', '10:00:00+0100', '10:00'],
  ['time', '23:59:60Z', '10:00:60Z'],
  ['date-time', '2027-03-14t10:00:00z', '2027-03-14'],
  ['date-time', '2027-03-14T10:00:00+0000', '2027-03-14T10:00:00'],
  ['duration', 'P3D', '3 days'],
  ['email', 'rose@garden.example', 'rose'],
  ['hostname', 'garden.example', 'garden example'],
  ['ipv4', '192.0.2.9', '192.0.2'],
  ['ipv6', '2001:db8::1', '192.0.2.9'],
  ['uri', 'https://garden.example/beds', 'beds'],
  ['uuid', '123e4567-e89b-12d3-a456-426614174000', '123e4567'],
  ['byte', 'cGVhcg==', 'pear!'],
])('it checks a text against the format %s', (format, fits, breaks) => {
  const checker = buildFormChecker({ format });

  expect([checker?.isFitting(fits), checker?.isFitting(breaks)]).toStrictEqual([true, false]);
});

test.each(['starts-with', 'hasOwnProperty'])(
  'it takes any text for the format %s, which it does not know',
  (format) => {
    expect(buildFormChecker({ format })?.isFitting('beds/3')).toBe(true);
  },
);

test.each<[string, JsonObject]>([
  ['points at a part that it lacks', { properties: { row: { $ref: '#/$defs/row' } } }],
  [
    'points at a part named like one of every object',
    { properties: { row: { $ref: '#/$defs/constructor' } }, $defs: { row: {} } },
  ],
  ['points outside itself', { properties: { row: { $ref: 'https://garden.example/row' } } }],
  ['is itself', { $ref: '#' }],
  ['is anything but itself', { not: { $ref: '#' } }],
  ['is itself, the older way', { allOf: [{ $recursiveRef: '#' }] }],
  [
    'has a part with an address of its own that is itself',
    {
      $defs: { bed: { $id: 'bed', $recursiveAnchor: true, $recursiveRef: '#' } },
      properties: { row: { $ref: 'bed' } },
    },
  ],
  [
    'has two parts that are each other',
    { $defs: { row: { anyOf: [{ $ref: '#/$defs/bed' }] }, bed: { $ref: '#/$defs/row' } } },
  ],
  [
    'gives two parts one address',
    { $defs: { row: { $id: 'row' }, bed: { $id: 'row' } }, $ref: 'row' },
  ],
  ['has an address that is none', { $id: 'https://', properties: {} }],
  ['takes null for no type', { nullable: true }],
])('it returns null for a form that %s', (_name, form) => {
  expect(buildFormChecker(form)).toBeNull();
});

test.each([
  [50, false],
  [51, true],
])('it returns null for more than 50 parts with an address of their own: %d', (count, isNull) => {
  const form = Array.from({ length: count }).reduce<JsonObject>(
    (inner, _, index) => ({ $id: `bed${index}`, items: inner }),
    {},
  );

  expect(buildFormChecker(form) === null).toBe(isNull);
});

test('it returns null for a form whose parts double the work at each step', () => {
  const parts = Array.from({ length: 30 }, (_, step): [string, JsonObject] => [
    `step${step}`,
    { allOf: [{ $ref: `#/$defs/step${step + 1}` }, { $ref: `#/$defs/step${step + 1}` }] },
  ]);

  const form = { $ref: '#/$defs/step0', $defs: { ...Object.fromEntries(parts), step30: {} } };

  expect(buildFormChecker(form)).toBeNull();
});

test('it finds a value too deep to check, and throws nothing', () => {
  const checker = buildFormChecker({ type: 'object', additionalProperties: { $ref: '#' } });
  const deep = Array.from({ length: 50_000 }).reduce<JsonObject>((inner) => ({ bed: inner }), {});

  expect([checker?.isFitting(deep), checker?.collectFaults(deep)]).toStrictEqual([
    false,
    [{ path: [], message: 'is too deep to check' }],
  ]);
});

test.each<[string, JsonObject, JsonValue, { path: (string | number)[]; message: string }[]]>([
  [
    'a field that is missing',
    { properties: { bed: { items: { required: ['plum tree'] } } } },
    { bed: [{ 'plum tree': 1 }, {}] },
    [{ path: ['bed', 1], message: "must have required property 'plum tree'" }],
  ],
  [
    'each field that is wrong',
    { properties: { row: { maximum: 30 }, name: { type: ['string', 'null'] } } },
    { row: 40, name: 7 },
    [
      { path: ['row'], message: 'must be <= 30' },
      { path: ['name'], message: 'must be string,null' },
    ],
  ],
  [
    'a field that the form refuses',
    { properties: { row: {} }, additionalProperties: false },
    { row: 1, force: true },
    [{ path: [], message: 'must NOT have additional properties' }],
  ],
  [
    'a field that only the call names',
    { additionalProperties: { type: 'number' } },
    { thistle: 'nettle' },
    [{ path: ['*'], message: 'must be number' }],
  ],
  [
    'a word that is no choice',
    { properties: { size: { enum: ['low', 'high'] } } },
    { size: 'thistle' },
    [{ path: ['size'], message: 'must be equal to one of the allowed values' }],
  ],
  [
    'a text that is too long',
    { properties: { $ref: { maxLength: 2 } } },
    { $ref: '🌳🌳🌳' },
    [{ path: ['$ref'], message: 'is 3 characters, 1 over the 2 limit' }],
  ],
  [
    'a text that misses the pattern of a part',
    { properties: { name: { $ref: '#/$defs/name' } }, $defs: { name: { pattern: '^a' } } },
    { name: 'plum' },
    [{ path: ['name'], message: 'must match pattern "^a"' }],
  ],
  [
    'a value that fits no choice',
    { properties: { row: { anyOf: [{ type: 'string' }, { type: 'null' }] } } },
    { row: 7 },
    [
      { path: ['row'], message: 'must be string' },
      { path: ['row'], message: 'must be null' },
      { path: ['row'], message: 'must match a schema in anyOf' },
    ],
  ],
  [
    'a value that must not fit',
    { properties: { row: { not: { type: 'string' } } } },
    { row: 'thistle' },
    [{ path: ['row'], message: 'must NOT be valid' }],
  ],
  [
    'too many entries of one form',
    { contains: { type: 'string' }, maxContains: 1 },
    ['a', 'b'],
    [{ path: [], message: 'must contain at least 1 and no more than 1 valid item(s)' }],
  ],
  [
    'a field that needs another',
    { dependentRequired: { row: ['bed'] } },
    { row: 1 },
    [{ path: [], message: 'must have property bed when property row is present' }],
  ],
  [
    'the branch that a value takes',
    { if: { type: 'string' }, else: { type: 'number' } },
    true,
    [
      { path: [], message: 'must be number' },
      { path: [], message: 'must match "else" schema' },
    ],
  ],
])('it says where the fault is and what the form wants, for %s', (_name, form, value, faults) => {
  expect(buildFormChecker(form)?.collectFaults(value)).toStrictEqual(faults);
});

test('it checks two forms that carry one address', () => {
  const form = { $id: 'https://garden.example/bed', required: ['row'] };
  const first = buildFormChecker(form);
  const second = buildFormChecker(form);

  expect([first?.isFitting({ row: 1 }), second?.isFitting({})]).toStrictEqual([true, false]);
});
