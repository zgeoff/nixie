import { expect, test } from 'bun:test';
import { digestCard } from './digest-card.ts';

function setupTest() {
  const card = {
    sentence: 'Forget the note “Bike service”',
    fields: [{ label: 'Read at version', value: '2' }],
    approveLabel: 'Forget note',
    drawnFrom: 'active at version 2',
  };

  return { card };
}

test('it gives the same hash for the same card on the same hold', () => {
  const ctx = setupTest();

  expect(digestCard('h-1', ctx.card).cardHash).toBe(digestCard('h-1', { ...ctx.card }).cardHash);
});

test.each([
  { name: 'another hold', holdID: 'h-2', change: {} },
  { name: 'other words', holdID: 'h-1', change: { sentence: 'Forget the note “Bike”' } },
  {
    name: 'a state the owner never sees',
    holdID: 'h-1',
    change: { drawnFrom: 'active at version 3' },
  },
])('it gives another hash for $name', (row) => {
  const ctx = setupTest();
  const changed = digestCard(row.holdID, { ...ctx.card, ...row.change });

  expect(changed.cardHash).not.toBe(digestCard('h-1', ctx.card).cardHash);
});

test('it hashes a hold with no card, and shows none', () => {
  const drawn = digestCard('h-1', null);

  expect({ shown: drawn.shown, hasHash: drawn.cardHash.length > 0 }).toStrictEqual({
    shown: null,
    hasHash: true,
  });
});
