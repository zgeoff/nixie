import { expect, test } from 'bun:test';
import { pickPlaceLevel, rankLevel } from './pick-place-level';

function setupTest() {
  return { key: { kind: 'site', domain: 'example.org', subdomains: false } as const };
}

test.each([
  {
    title: 'in the blocked rule',
    mark: null,
    lists: { blocked: ['example.org'], read: [], act: [] },
    level: 'blocked',
  },
  {
    title: 'in the blocked rule, whatever its mark',
    mark: 'known',
    lists: { blocked: ['Example.org'], read: ['example.org'], act: ['example.org'] },
    level: 'blocked',
  },
  {
    title: 'in the act rule',
    mark: 'known',
    lists: { blocked: [], read: ['example.org'], act: ['example.org'] },
    level: 'act',
  },
  {
    title: 'in the read rule only',
    mark: 'known',
    lists: { blocked: [], read: ['example.org'], act: [] },
    level: 'read',
  },
  {
    title: 'with a known mark and no rule',
    mark: 'known',
    lists: { blocked: [], read: [], act: [] },
    level: 'known',
  },
  {
    title: 'with a self mark',
    mark: 'self',
    lists: { blocked: [], read: ['example.org'], act: [] },
    level: 'self',
  },
  {
    title: 'with no mark and no rule',
    mark: null,
    lists: { blocked: [], read: [], act: [] },
    level: 'none',
  },
] as const)('#pickPlaceLevel reads a place $title as $level', (row) => {
  const ctx = setupTest();

  expect(pickPlaceLevel({ key: ctx.key, mark: row.mark }, row.lists)).toBe(row.level);
});

test('#rankLevel puts the levels in the order of what they allow', () => {
  const ranked = ['blocked', 'known', 'read', 'act', 'self'] as const;

  expect(ranked.map((level) => rankLevel(level))).toStrictEqual([0, 1, 2, 3, 4]);
});

test('#rankLevel puts a place with no mark below a place you know and above a blocked one', () => {
  expect([rankLevel('blocked'), rankLevel('none'), rankLevel('known')]).toStrictEqual([0, 0.5, 1]);
});
