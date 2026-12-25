import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { isBoundedForm } from './is-bounded-form.ts';

test('it takes a form that uses one part twice', () => {
  const form = {
    type: 'object',
    properties: { from: { $ref: '#/$defs/bed' }, to: { $ref: '#/$defs/bed' } },
    $defs: { bed: { type: 'object', properties: { row: { type: 'integer' } } } },
  };

  expect(isBoundedForm(form)).toBe(true);
});

test('it takes a value to choose from that looks like a reference', () => {
  const properties = {
    row: { enum: ['pear', { $ref: '#/$defs/no' }] },
    bed: { const: { $ref: '#/$defs/no' } },
  };

  expect(isBoundedForm({ type: 'object', properties })).toBe(true);
});

test('it refuses a reference to nothing in an argument that is named like a keyword', () => {
  const properties = { enum: { $ref: '#/$defs/no' } };

  expect(isBoundedForm({ type: 'object', properties })).toBe(false);
});

test.each<[string, (deep: JsonObject) => JsonObject]>([
  ['holds one part in another', (deep) => ({ type: 'object', properties: { row: deep } })],
  ['keeps them in a part that nothing names', (deep) => ({ type: 'object', $defs: { row: deep } })],
])('it refuses a form that is a thousand steps deep, when it %s', (_name, build) => {
  const deep = Array.from({ length: 1000 }).reduce<JsonObject>((inner) => ({ items: inner }), {});

  expect(isBoundedForm(build(deep))).toBe(false);
});

test('it refuses a form whose parts name one another a thousand steps deep', () => {
  const parts = Array.from({ length: 1000 }, (_, index) => [
    `bed${index}`,
    index === 999 ? {} : { $ref: `#/$defs/bed${index + 1}` },
  ]);

  const form = { type: 'object', allOf: [{ $ref: '#/$defs/bed0' }] };

  expect(isBoundedForm({ ...form, $defs: Object.fromEntries(parts) })).toBe(false);
});

test('it refuses a form that repeats one long text over and over', () => {
  const beds = Array.from({ length: 900 }, (_, index) => [`bed${index}`, { $ref: '#/$defs/bed' }]);

  const form = {
    type: 'object',
    properties: Object.fromEntries(beds),
    $defs: { bed: { type: 'string', description: 'a'.repeat(20_000) } },
  };

  expect(isBoundedForm(form)).toBe(false);
});

test.each([
  ['named like a property of every object', '#/$defs/constructor'],
  ['that stands under the other word for parts', '#/definitions/row'],
])('it refuses a form that points at a missing part %s', (_name, $ref) => {
  const form = {
    type: 'object',
    properties: { bed: { $ref } },
    $defs: { row: { type: 'integer' } },
  };

  expect(isBoundedForm(form)).toBe(false);
});

test.each([
  ['a part that is itself', { bed: { $ref: '#/$defs/bed' } }],
  [
    'two parts that lead to each other',
    { bed: { anyOf: [{ $ref: '#/$defs/row' }] }, row: { $ref: '#/$defs/bed' } },
  ],
  ['a part that leads to the whole form', { bed: { $ref: '#' } }],
  [
    'parts that double at each step',
    {
      ...Object.fromEntries(
        Array.from({ length: 30 }, (_, step): [string, JsonObject] => [
          `step${step}`,
          { anyOf: [{ $ref: `#/$defs/step${step + 1}` }, { $ref: `#/$defs/step${step + 1}` }] },
        ]),
      ),
      bed: { $ref: '#/$defs/step0' },
      step30: { type: 'string' },
    },
  ],
])('it refuses a form with %s, whose check would not end', (_name, parts) => {
  const form = { type: 'object', properties: { bed: { $ref: '#/$defs/bed' } }, $defs: parts };

  expect(isBoundedForm(form)).toBe(false);
});
