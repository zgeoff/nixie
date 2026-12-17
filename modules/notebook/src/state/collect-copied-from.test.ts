import { expect, test } from 'bun:test';
import { collectCopiedFrom } from './collect-copied-from.ts';

test('it returns every history event an imported notebook event was copied from, in order', () => {
  expect(
    collectCopiedFrom({
      origin: 'imported',
      references: [
        { role: 'copied-from', target: { type: 'event', id: 'history-27' } },
        { role: 'copies', target: { type: 'note', id: 'note-3' } },
        { role: 'copied-from', target: { type: 'event', id: 'history-31' } },
      ],
    }),
  ).toStrictEqual(['history-27', 'history-31']);
});

test('it ignores a copied-from reference on a native notebook event', () => {
  expect(
    collectCopiedFrom({
      origin: 'native',
      references: [{ role: 'copied-from', target: { type: 'event', id: 'reminder-event-4' } }],
    }),
  ).toStrictEqual([]);
});

test.each([
  { name: 'another role', role: 'cites', type: 'event' },
  { name: 'a target that is not an event', role: 'copied-from', type: 'note' },
])('it ignores an imported reference with $name', (row) => {
  expect(
    collectCopiedFrom({
      origin: 'imported',
      references: [{ role: row.role, target: { type: row.type, id: 'history-27' } }],
    }),
  ).toStrictEqual([]);
});
