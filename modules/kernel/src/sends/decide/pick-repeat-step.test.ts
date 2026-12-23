import { expect, test } from 'bun:test';
import type { UnknownReason } from '../types.ts';
import type { RepeatFacts } from './pick-repeat-step.ts';
import { pickRepeatStep } from './pick-repeat-step.ts';

function setupTest() {
  const lost: RepeatFacts = {
    retry: { kind: 'repeatable' },
    isAnswered: false,
    hasProbe: false,
    isRestored: false,
    streak: 1,
    attempts: 1,
    tries: 5,
    keyFirstAttemptAtMs: 0,
    nowMs: 1000,
  };

  return { lost };
}

test.each([
  { name: 'a repeatable send', facts: {} },
  { name: 'a repeatable send whose probe could not tell', facts: { hasProbe: true } },
  { name: 'a repeatable send of a restored store', facts: { isRestored: true } },
  {
    name: 'a send whose key the service still holds',
    facts: { retry: { kind: 'with-key', windowMs: 60_000 } },
  },
] satisfies { name: string; facts: Partial<RepeatFacts> }[])(
  'it goes again after the first wait for $name',
  (row) => {
    const ctx = setupTest();

    expect(pickRepeatStep({ ...ctx.lost, ...row.facts })).toStrictEqual({
      kind: 'retry',
      atMs: 31_000,
    });
  },
);

test.each([
  { reason: 'no-retry', facts: { retry: { kind: 'never' } } },
  { reason: 'probe-unknown', facts: { retry: { kind: 'never' }, hasProbe: true } },
  {
    reason: 'probe-unknown',
    facts: { retry: { kind: 'with-key', windowMs: 60_000 }, hasProbe: true },
  },
  { reason: 'key-expired', facts: { retry: { kind: 'with-key', windowMs: 31_000 } } },
  {
    reason: 'restored',
    facts: { retry: { kind: 'with-key', windowMs: 60_000 }, isRestored: true },
  },
  { reason: 'unknown-streak', facts: { streak: 3 } },
  { reason: 'retries-exhausted', facts: { attempts: 5 } },
  { reason: 'retries-exhausted', facts: { tries: 1 } },
] satisfies { reason: UnknownReason; facts: Partial<RepeatFacts> }[])(
  'it gives up as $reason with $facts',
  (row) => {
    const ctx = setupTest();

    expect(pickRepeatStep({ ...ctx.lost, ...row.facts })).toStrictEqual({
      kind: 'give-up',
      reason: row.reason,
    });
  },
);

test.each([
  { retry: { kind: 'never' } },
  { retry: { kind: 'never' }, hasProbe: true },
  { retry: { kind: 'with-key', windowMs: 1000 } },
  { retry: { kind: 'with-key', windowMs: 60_000 }, hasProbe: true },
  { retry: { kind: 'repeatable' }, streak: 3, attempts: 5 },
] satisfies Partial<RepeatFacts>[])('it goes on at once with your answer with %j', (facts) => {
  const ctx = setupTest();

  expect(pickRepeatStep({ ...ctx.lost, ...facts, isAnswered: true })).toStrictEqual({
    kind: 'retry',
    atMs: 1000,
  });
});
