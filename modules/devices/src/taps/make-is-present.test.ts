import { expect, test } from 'bun:test';
import { makeIsPresent } from './make-is-present.ts';

test.each([
  {
    title: 'a tap for recent',
    evidence: { kind: 'tap', passkeyID: 'p-1', lockNumber: 0 },
    level: 'recent',
    isMet: true,
  },
  {
    title: 'a tap for every-time',
    evidence: { kind: 'tap', passkeyID: 'p-1', lockNumber: 0 },
    level: 'every-time',
    isMet: true,
  },
  {
    title: 'a window for recent',
    evidence: { kind: 'window', passkeyID: 'p-1', lockNumber: 0, untilMs: 9 },
    level: 'recent',
    isMet: true,
  },
  {
    title: 'a window for every-time',
    evidence: { kind: 'window', passkeyID: 'p-1', lockNumber: 0, untilMs: 9 },
    level: 'every-time',
    isMet: false,
  },
  { title: 'no tap at all', evidence: { kind: 'wave' }, level: 'recent', isMet: false },
] as const)('it answers $isMet to $title', (row) => {
  const isPresent = makeIsPresent('http');

  expect(isPresent({ transport: 'http', evidence: row.evidence }, row.level)).toBe(row.isMet);
});

test('it takes no evidence from another transport', () => {
  const isPresent = makeIsPresent('http');

  expect(
    isPresent(
      { transport: 'push', evidence: { kind: 'tap', passkeyID: 'p-1', lockNumber: 0 } },
      'recent',
    ),
  ).toBeFalse();
});
