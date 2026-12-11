import { expect, test } from 'bun:test';
import { pickLevelMove, planPlaceLevel } from './plan-place-level';

test.each([
  { level: 'blocked', lists: { blocked: true, read: false, act: false }, isMarked: false },
  { level: 'known', lists: { blocked: false, read: false, act: false }, isMarked: true },
  { level: 'read', lists: { blocked: false, read: true, act: false }, isMarked: true },
  { level: 'act', lists: { blocked: false, read: true, act: true }, isMarked: true },
] as const)('#planPlaceLevel lists a place at $level in the rules that give the level', (row) => {
  expect(planPlaceLevel(row.level)).toStrictEqual({ lists: row.lists, isMarked: row.isMarked });
});

test.each([
  { from: 'none', to: 'known', move: 'widening' },
  { from: 'known', to: 'none', move: 'narrowing' },
  { from: 'blocked', to: 'known', move: 'widening' },
  { from: 'known', to: 'blocked', move: 'narrowing' },
  { from: 'read', to: 'act', move: 'widening' },
  { from: 'act', to: 'read', move: 'narrowing' },
  { from: 'read', to: 'read', move: 'same' },
] as const)('#pickLevelMove reads a change from $from to $to as $move', (row) => {
  expect(pickLevelMove(row.from, row.to)).toBe(row.move);
});
