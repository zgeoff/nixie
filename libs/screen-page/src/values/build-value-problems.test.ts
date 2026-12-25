import { expect, test } from 'bun:test';
import { buildValueProblems } from './build-value-problems.ts';

test.each([
  ['a text', { type: 'string' }, 'North'],
  ['a whole number', { type: 'integer' }, 3],
  ['a list', { type: 'array', items: { type: 'number' } }, [1, 2.5]],
  ['nothing', { type: 'null' }, null],
  [
    'one of the listed values, whatever the order of its keys',
    { enum: [{ port: 1, tides: [2] }] },
    { tides: [2], port: 1 },
  ],
  ['anything, for a schema that asks for nothing', {}, { deep: [true] }],
  ['an object with a field that its schema leaves open', { type: 'object' }, { any: 1 }],
])('it finds no problem in %s', (_what, schema, value) => {
  expect(buildValueProblems(schema, value, 'inputs')).toStrictEqual([]);
});

test.each([
  ['a number for a text', { type: 'string' }, 4, 'inputs must be a string.'],
  ['a list for an object', { type: 'object' }, [], 'inputs must be a object.'],
  ['a part of a whole number', { type: 'integer' }, 1.5, 'inputs must be a integer.'],
  [
    'a value that is not listed',
    { enum: ['North', 'South'] },
    'East',
    'inputs is not an allowed value.',
  ],
  [
    'a field that is missing',
    { type: 'object', required: ['port'] },
    {},
    'inputs.port is required.',
  ],
  [
    'a field that nobody declared',
    { type: 'object', properties: {}, additionalProperties: false },
    { port: 'North' },
    'inputs.port is not declared.',
  ],
  [
    'a bad item of a list in a field',
    { properties: { ports: { type: 'array', items: { type: 'string' } } } },
    { ports: ['North', 4] },
    'inputs.ports[1] must be a string.',
  ],
  [
    'a field that only an object inherits',
    { type: 'object', required: ['toString'] },
    {},
    'inputs.toString is required.',
  ],
])('it names %s', (_what, schema, value, problem) => {
  expect(buildValueProblems(schema, value, 'inputs')).toStrictEqual([problem]);
});

test.each([
  ['a word it does not know', { type: 'string', pattern: '^a' }],
  ['a type it does not know', { type: 'date' }],
  ['a bad schema in a field that the value leaves out', { properties: { at: { type: 'date' } } }],
  ['a bad schema for the items of an empty list', { items: { type: 'date' } }],
])('it refuses a schema with %s', (_what, schema) => {
  expect(buildValueProblems(schema, undefined, 'inputs')).toStrictEqual([
    expect.stringMatching(/^inputs.* has a schema that isn't supported\.$/u),
  ]);
});

test.each([
  ['it takes a schema 12 levels deep', 12, 0],
  ['it refuses a schema that goes deeper', 13, 1],
])('it checks the depth: %s', (_title, levels, count) => {
  const schema = Array.from({ length: levels }).reduce<object>(
    (inner) => ({ type: 'object', properties: { in: inner } }),
    { type: 'string' },
  );

  expect(buildValueProblems(schema, {}, 'inputs')).toHaveLength(count);
});
