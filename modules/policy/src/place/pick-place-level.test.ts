import { expect, test } from 'bun:test';
import { pickLevelMove, pickPlaceLevel, rankLevel } from './pick-place-level';

function setupTest() {
  return { key: { kind: 'site', domain: 'example.org', subdomains: false } as const };
}

test.each([
  { title: 'in the blocked rule', mark: null, blocked: ['example.org'], level: 'blocked' },
  {
    title: 'in the blocked rule, whatever its mark',
    mark: 'known',
    blocked: ['Example.org'],
    level: 'blocked',
  },
  { title: 'with a known mark and no block', mark: 'known', blocked: [], level: 'known' },
  { title: 'with a self mark', mark: 'self', blocked: [], level: 'self' },
  { title: 'with no mark and no block', mark: null, blocked: [], level: 'none' },
] as const)('#pickPlaceLevel reads a place $title as $level', (row) => {
  const ctx = setupTest();

  expect(pickPlaceLevel({ key: ctx.key, mark: row.mark }, row.blocked)).toBe(row.level);
});

test('#rankLevel puts a place with no mark below a place you know and above a blocked one', () => {
  expect([rankLevel('blocked'), rankLevel('none'), rankLevel('known')]).toStrictEqual([0, 1, 2]);
});

test.each([
  { from: 'blocked', to: 'known', move: 'widening' },
  { from: 'none', to: 'known', move: 'widening' },
  { from: 'known', to: 'blocked', move: 'narrowing' },
  { from: 'none', to: 'blocked', move: 'narrowing' },
  { from: 'known', to: 'known', move: 'same' },
] as const)('#pickLevelMove reads a move from $from to $to as $move', (row) => {
  expect(pickLevelMove(row.from, row.to)).toBe(row.move);
});
