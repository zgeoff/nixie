import { expect, test } from 'bun:test';
import type { UnknownReason } from '../types.ts';
import type { ClaimBarFacts } from './pick-claim-bar.ts';
import { pickClaimBar } from './pick-claim-bar.ts';

function setupTest() {
  const lost: ClaimBarFacts = {
    retry: { kind: 'with-key', windowMs: 1000 },
    mayHaveGone: true,
    isOwnerRetry: false,
    isAnswered: false,
    isRestored: false,
    keyFirstAttemptAtMs: 0,
    nowMs: 1000,
  };

  return { lost };
}

test.each([
  { bar: 'key-expired', facts: {} },
  { bar: null, facts: { nowMs: 999 } },
  { bar: null, facts: { mayHaveGone: false } },
  { bar: null, facts: { isOwnerRetry: true } },
  { bar: null, facts: { isAnswered: true } },
  { bar: null, facts: { retry: { kind: 'never' }, isAnswered: true } },
  { bar: 'restored', facts: { nowMs: 999, isRestored: true } },
  { bar: 'no-retry', facts: { retry: { kind: 'never' } } },
  { bar: null, facts: { retry: { kind: 'never' }, mayHaveGone: false } },
  { bar: null, facts: { retry: { kind: 'repeatable' }, isRestored: true } },
] satisfies { bar: UnknownReason | null; facts: Partial<ClaimBarFacts> }[])(
  'it gives $bar with $facts',
  (row) => {
    const ctx = setupTest();

    expect(pickClaimBar({ ...ctx.lost, ...row.facts })).toBe(row.bar);
  },
);
