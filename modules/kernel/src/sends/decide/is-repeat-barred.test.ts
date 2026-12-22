import { expect, test } from 'bun:test';
import { isRepeatBarred } from './is-repeat-barred.ts';

test.each([
  {
    title: 'bars a send that may have gone and must not repeat',
    facts: { retry: { kind: 'never' }, isFoundMissing: false, unknownStreak: 1 },
    isBarred: true,
  },
  {
    title: 'lets a send with no unknown outcome go',
    facts: { retry: { kind: 'never' }, isFoundMissing: false, unknownStreak: 0 },
    isBarred: false,
  },
  {
    title: 'lets a send that a probe found missing go again',
    facts: { retry: { kind: 'never' }, isFoundMissing: true, unknownStreak: 1 },
    isBarred: false,
  },
  {
    title: 'lets a repeatable send go again',
    facts: { retry: { kind: 'repeatable' }, isFoundMissing: false, unknownStreak: 1 },
    isBarred: false,
  },
] as const)('it $title', (row) => {
  expect(isRepeatBarred(row.facts)).toBe(row.isBarred);
});
