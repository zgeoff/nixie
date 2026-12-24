import { expect, test } from 'bun:test';
import { z } from 'zod';
import { changeInputSchema } from './constants.ts';

test('it shows a model every field of a change at the root', () => {
  expect(z.toJSONSchema(changeInputSchema, { io: 'input' })).toMatchObject({
    type: 'object',
    properties: { kind: {}, rule: {}, base: {}, body: {} },
    required: ['kind'],
  });
});

test.each([
  { kind: 'write', body: { name: 'notes', ruling: 'ask' } },
  { kind: 'edit', rule: 'rul_3k9a', base: 2, body: { name: 'notes', ruling: 'ask' } },
  { kind: 'retire', rule: 'rul_3k9a', base: 2 },
  { kind: 'restore', rule: 'rul_3k9a', base: 2 },
])('it takes a whole change of the kind $kind', (change) => {
  expect(changeInputSchema.parse(change)).toStrictEqual(change);
});

test.each([
  ['a write with no body', { kind: 'write' }, ['body']],
  [
    'an edit with no version',
    { kind: 'edit', rule: 'rul_3k9a', body: { name: 'notes', ruling: 'ask' } },
    ['base'],
  ],
  ['a retire that names no rule', { kind: 'retire', base: 2 }, ['rule']],
  [
    'a retire with a body',
    { kind: 'retire', rule: 'rul_3k9a', base: 2, body: { name: 'notes', ruling: 'ask' } },
    [],
  ],
  [
    'a write that names a rule',
    { kind: 'write', rule: 'rul_3k9a', body: { name: 'notes', ruling: 'ask' } },
    [],
  ],
])('it refuses %s, and names the field', (_title, change, path) => {
  const parsed = changeInputSchema.safeParse(change);

  expect(parsed.error?.issues.map((issue) => issue.path)).toStrictEqual([path]);
});
