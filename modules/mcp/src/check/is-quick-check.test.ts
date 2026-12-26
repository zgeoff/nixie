import { expect, test } from 'bun:test';
import { dereference } from '@cfworker/json-schema';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { buildPreparedForm } from './build-prepared-form.ts';
import { isQuickCheck } from './is-quick-check.ts';

test.each<[string, JsonObject, JsonValue, JsonValue]>([
  [
    'many parts for each entry',
    { items: { allOf: Array.from({ length: 50 }, () => ({})) } },
    Array.from({ length: 10 }, () => 0),
    Array.from({ length: 50 }, () => 0),
  ],
  [
    'a part that holds itself twice',
    { items: { allOf: [{ $ref: '#' }, { $ref: '#' }] } },
    [[[0]]],
    Array.from({ length: 12 }).reduce<JsonValue>((inner) => [inner], 0),
  ],
  [
    'many patterns for each field',
    {
      patternProperties: Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [`^bed${index}`, {}]),
      ),
    },
    { bed0: 0 },
    { bed0: 0, bed1: 0, bed2: 0, bed3: 0 },
  ],
  [
    'a part that one entry must fit',
    { contains: { type: 'string' } },
    Array.from({ length: 10 }, () => 0),
    Array.from({ length: 100 }, () => 0),
  ],
  [
    'entries that must all differ',
    { uniqueItems: true },
    Array.from({ length: 100 }, (_, index) => index),
    Array.from({ length: 300 }, (_, index) => index),
  ],
  [
    'a few fields for each entry',
    {
      items: {
        properties: {
          id: { type: 'integer' },
          author: { anyOf: [{ $ref: '#/$defs/person' }, { type: 'null' }] },
          keepers: { items: { anyOf: [{ $ref: '#/$defs/person' }, { type: 'null' }] } },
        },
        required: ['id'],
      },
      $defs: { person: { properties: { name: { type: 'string' } }, required: ['name'] } },
    },
    Array.from({ length: 40 }, () => ({
      id: 1,
      author: { name: 'Rose' },
      keepers: [{ name: 'Robin' }, null],
    })),
    Array.from({ length: 80 }, () => ({
      id: 1,
      author: { name: 'Rose' },
      keepers: [{ name: 'Robin' }, null],
    })),
  ],
])(
  'it takes a small value and no larger one within 1,000 steps, for a form with %s',
  (_name, form, small, large) => {
    const prepared = buildPreparedForm(form);

    const nodes = {
      root: prepared.schema,
      nodes: prepared.nodes,
      lookup: dereference(prepared.schema),
    };

    expect([isQuickCheck(nodes, small, 1000), isQuickCheck(nodes, large, 1000)]).toStrictEqual([
      true,
      false,
    ]);
  },
);
