import { expect, test } from 'bun:test';
import { findCopiedFrom } from './find-copied-from.ts';

test('it returns the history event an imported notebook event was copied from', () => {
  expect(
    findCopiedFrom({
      origin: 'imported',
      references: [{ role: 'copied-from', target: { type: 'event', id: 'history-27' } }],
    }),
  ).toBe('history-27');
});

test('it ignores a copied-from reference on a native notebook event', () => {
  expect(
    findCopiedFrom({
      origin: 'native',
      references: [{ role: 'copied-from', target: { type: 'event', id: 'reminder-event-4' } }],
    }),
  ).toBeNull();
});

test.each([
  { name: 'another role', role: 'cites', type: 'event' },
  { name: 'a target that is not an event', role: 'copied-from', type: 'note' },
])('it ignores an imported reference with $name', (row) => {
  expect(
    findCopiedFrom({
      origin: 'imported',
      references: [{ role: row.role, target: { type: row.type, id: 'history-27' } }],
    }),
  ).toBeNull();
});
