import { expect, test } from 'bun:test';
import { collectCopiedFrom } from './collect-copied-from.ts';

test('it returns each copied-from event of an imported event', () => {
  const references = [
    { role: 'copied-from', target: { type: 'event', id: 'e-1' } },
    { role: 'copied-from', target: { type: 'event', id: 'e-2' } },
  ];

  expect(collectCopiedFrom({ origin: 'imported', references })).toStrictEqual(['e-1', 'e-2']);
});

test('it ignores copied-from references on a native event', () => {
  const references = [{ role: 'copied-from', target: { type: 'event', id: 'e-1' } }];

  expect(collectCopiedFrom({ origin: 'native', references })).toStrictEqual([]);
});

test.each([
  ['another role', { role: 'copies', target: { type: 'event', id: 'e-1' } }],
  ['another target type', { role: 'copied-from', target: { type: 'reminder', id: 'r-1' } }],
])('it ignores a reference with %s', (_name, reference) => {
  expect(collectCopiedFrom({ origin: 'imported', references: [reference] })).toStrictEqual([]);
});
