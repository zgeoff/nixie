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
