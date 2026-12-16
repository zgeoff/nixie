import { expect, test } from 'bun:test';
import { collectMemoryMismatches } from './collect-memory-mismatches.ts';

function setupTest() {
  const item = {
    item_id: 'item-1',
    short_id: 'kq3v9x0a2b',
    state: 'retired',
    version: 3,
    is_pinned: 0,
    subject: 'shared',
    until: null,
  };

  const row = {
    short_id: 'kq3v9x0a2b',
    state: 'retired',
    version: 3,
    is_pinned: 0,
    subject: 'shared',
  };

  return { item, row };
}

test('it finds no mismatch when the staged row reads as v1 showed the item', () => {
  const ctx = setupTest();

  expect(collectMemoryMismatches([ctx.item], [{ itemID: 'item-1', row: ctx.row }])).toStrictEqual(
    [],
  );
});

test('it reads a forgetting v1 item as forgotten, unpinned and with no subject', () => {
  const ctx = setupTest();

  expect(
    collectMemoryMismatches(
      [{ ...ctx.item, state: 'forgetting', is_pinned: 1 }],
      [{ itemID: 'item-1', row: { ...ctx.row, state: 'forgotten', subject: null } }],
    ),
  ).toStrictEqual([]);
});

test.each([
  { name: 'a missing row', row: undefined, what: 'memory-item-missing' },
  { name: 'another version', row: { version: 2 }, what: 'memory-item-version' },
  { name: 'another pin', row: { is_pinned: 1 }, what: 'memory-item-is-pinned' },
  { name: 'another subject', row: { subject: 'owner' }, what: 'memory-item-subject' },
])('it reports $name', (entry) => {
  const ctx = setupTest();
  const row = entry.row === undefined ? undefined : { ...ctx.row, ...entry.row };

  expect(collectMemoryMismatches([ctx.item], [{ itemID: 'item-1', row }])).toStrictEqual([
    { what: entry.what, detail: expect.stringContaining('item-1') },
  ]);
});
