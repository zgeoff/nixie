import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { collectTextArguments } from './collect-text-arguments.ts';

test.each([
  ['a text', { title: { type: 'string' } }, ['title']],
  ['a number and a yes or no', { count: { type: 'integer' }, force: { type: 'boolean' } }, []],
  [
    'a text inside an object',
    { filter: { type: 'object', properties: { owner: { type: 'string' } } } },
    ['filter'],
  ],
  ['a list of texts', { tags: { type: 'array', items: { type: 'string' } } }, ['tags']],
  ['a list of numbers', { rows: { type: 'array', items: { type: 'integer' } } }, []],
  [
    'a text in one place of a list',
    {
      pair: { type: 'array', prefixItems: [{ type: 'integer' }, { type: 'string' }], items: false },
    },
    ['pair'],
  ],
  ['a text or nothing', { note: { type: ['string', 'null'] } }, ['note']],
  ['a text or a number', { note: { anyOf: [{ type: 'integer' }, { type: 'string' }] } }, ['note']],
  [
    'an object that takes keys of texts',
    { labels: { type: 'object', additionalProperties: { type: 'string' } } },
    ['labels'],
  ],
  [
    'an object that takes numbers alone',
    { sizes: { type: 'object', additionalProperties: { type: 'number' } } },
    [],
  ],
  ['an object that says nothing of its other keys', { any: { type: 'object' } }, ['any']],
  ['words to choose from', { color: { enum: ['red', 'blue'] } }, []],
  ['objects to choose from', { color: { enum: [{ name: 'red' }] } }, ['color']],
  ['numbers to choose from', { size: { enum: [1, 2] } }, []],
  ['one fixed word', { mode: { const: 'fast' } }, []],
  ['one fixed number', { mode: { const: 1 } }, []],
  ['an argument with no type', { thing: {} }, ['thing']],
])('it finds the arguments that can hold text for %s', (_name, properties, names) => {
  expect(collectTextArguments({ type: 'object', properties })).toStrictEqual(names);
});

test('it follows a reference', () => {
  const form = {
    type: 'object',
    properties: { owner: { $ref: '#/$defs/name' }, row: { $ref: '#/$defs/count' } },
    $defs: { name: { type: 'string' }, count: { type: 'integer' } },
  };

  expect(collectTextArguments(form)).toStrictEqual(['owner']);
});

test('it finds an argument that another part of the form names', () => {
  const form = {
    type: 'object',
    properties: { row: { type: 'integer' } },
    allOf: [{ type: 'object', properties: { note: { type: 'string' }, row: { type: 'string' } } }],
  };

  expect(collectTextArguments(form)).toStrictEqual(['row', 'note']);
});

test.each<[string, JsonObject]>([
  ['the branch of an if', { if: {}, else: { properties: { note: { type: 'string' } } } }],
  [
    'a part that counts beside another argument',
    { dependentSchemas: { row: { properties: { note: { type: 'string' } } } } },
  ],
])('it finds an argument that only %s names', (_name, rest) => {
  expect(collectTextArguments({ type: 'object', ...rest })).toStrictEqual(['note']);
});

test.each<[string, JsonObject, readonly string[]]>([
  [
    'texts under the fields that a pattern names',
    {
      type: 'object',
      patternProperties: { '^x': { type: 'string' } },
      additionalProperties: false,
    },
    ['bed'],
  ],
  [
    'a text past the first entries of an older list',
    { type: 'array', items: [{ type: 'integer' }], additionalItems: { type: 'string' } },
    ['bed'],
  ],
  [
    'numbers alone in an older list',
    { type: 'array', items: [{ type: 'integer' }], additionalItems: false },
    [],
  ],
  ['itself and a number', { type: 'array', items: { $ref: '#/properties/bed' } }, []],
])('it reads an argument that holds %s', (_name, bed, names) => {
  expect(collectTextArguments({ type: 'object', properties: { bed } })).toStrictEqual(names);
});

test('it reads a deep list of numbers that names its type twice at each step', () => {
  const beds = Array.from({ length: 40 }).reduce<JsonObject>(
    (inner) => ({ type: ['array', 'array'], items: inner }),
    { type: 'integer' },
  );

  expect(collectTextArguments({ type: 'object', properties: { beds } })).toStrictEqual([]);
});

test('it finds nothing in a form with no arguments', () => {
  expect(collectTextArguments({ type: 'object' })).toStrictEqual([]);
});

test('it finds the named arguments of a form that takes others too', () => {
  const form = {
    type: 'object',
    properties: { row: { type: 'integer' }, note: { type: 'string' } },
    additionalProperties: true,
  };

  expect(collectTextArguments(form)).toStrictEqual(['note']);
});
