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

test('it takes a form with many parts of its own that name one another', () => {
  const parts = Array.from({ length: 200 }, (_, index): [string, JsonObject] => [
    `bed${index}`,
    {
      type: 'object',
      properties: { name: { type: 'string' }, next: { $ref: `#/$defs/bed${(index + 1) % 200}` } },
    },
  ]);

  const properties = { bed: { $ref: '#/$defs/bed199' }, row: { type: 'integer' } };

  expect(isBoundedForm({ properties, $defs: { ...Object.fromEntries(parts), bed199: {} } })).toBe(
    true,
  );
});

test.each(['$defs', 'definitions'])(
  'it refuses a form with a large part under %s that nothing names',
  (keyword) => {
    const large = { prefixItems: Array.from({ length: 6000 }, () => ({})) };

    expect(isBoundedForm({ type: 'object', [keyword]: { bed: large } })).toBe(false);
  },
);

test('it takes a value to choose from that looks like a reference', () => {
  const properties = {
    row: { enum: ['pear', { $ref: '#/$defs/no' }] },
    bed: { const: { $ref: '#/$defs/no' } },
  };

  expect(isBoundedForm({ type: 'object', properties })).toBe(true);
});

test.each([
  ['itself', { bed: { type: 'object', properties: { next: { $ref: '#/$defs/bed' } } } }],
  [
    'another that leads back',
    { bed: { items: { $ref: '#/$defs/row' } }, row: { items: { $ref: '#/$defs/bed' } } },
  ],
  ['the whole form', { bed: { $ref: '#' } }],
])('it takes a form with a part that leads to %s', (_name, $defs) => {
  const properties = { bed: { $ref: '#/$defs/bed' } };

  expect(isBoundedForm({ type: 'object', properties, $defs })).toBe(true);
});

test.each<[string, (deep: JsonObject) => JsonObject]>([
  ['holds one part in another', (deep) => ({ type: 'object', properties: { row: deep } })],
  ['keeps them in a part that nothing names', (deep) => ({ type: 'object', $defs: { row: deep } })],
])('it refuses a form that is a thousand steps deep, when it %s', (_name, build) => {
  const deep = Array.from({ length: 1000 }).reduce<JsonObject>((inner) => ({ items: inner }), {});

  expect(isBoundedForm(build(deep))).toBe(false);
});

test('it refuses a form whose parts name one another a thousand steps deep', () => {
  const parts = Array.from({ length: 1000 }, (_, index): [string, JsonObject] => [
    `bed${index}`,
    index === 999 ? {} : { $ref: `#/$defs/bed${index + 1}` },
  ]);

  const form = { type: 'object', allOf: [{ $ref: '#/$defs/bed0' }] };

  expect(isBoundedForm({ ...form, $defs: Object.fromEntries(parts) })).toBe(false);
});

test('it refuses a form that repeats one long text over and over', () => {
  const beds = Array.from({ length: 900 }, (_, index): [string, JsonObject] => [
    `bed${index}`,
    { $ref: '#/$defs/bed' },
  ]);

  const form = {
    type: 'object',
    properties: Object.fromEntries(beds),
    $defs: { bed: { type: 'string', description: 'a'.repeat(20_000) } },
  };

  expect(isBoundedForm(form)).toBe(false);
});

test.each(['anyOf', 'dependentSchemas'])(
  'it refuses a form whose parts double at each step through %s',
  (keyword) => {
    const parts = Array.from({ length: 30 }, (_, step): [string, JsonObject] => {
      const next = { $ref: `#/$defs/step${step + 1}` };

      return [
        `step${step}`,
        { [keyword]: keyword === 'anyOf' ? [next, next] : { row: next, bed: next } },
      ];
    });

    const form = {
      type: 'object',
      properties: { bed: { $ref: '#/$defs/step0' } },
      $defs: { ...Object.fromEntries(parts), step30: { type: 'string' } },
    };

    expect(isBoundedForm(form)).toBe(false);
  },
);
