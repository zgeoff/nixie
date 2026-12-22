import { expect, test } from 'bun:test';
import { pickRetryRule } from './pick-retry-rule.ts';

test.each([
  {
    title: 'the rule it was queued with when the operation may now repeat',
    queuedWith: { kind: 'never' },
    current: { kind: 'repeatable' },
    rule: { kind: 'never' },
  },
  {
    title: 'the current rule when the operation may no longer repeat',
    queuedWith: { kind: 'repeatable' },
    current: { kind: 'never' },
    rule: { kind: 'never' },
  },
  {
    title: 'the key it was queued with when the operation may now repeat without one',
    queuedWith: { kind: 'with-key', windowMs: 60_000 },
    current: { kind: 'repeatable' },
    rule: { kind: 'with-key', windowMs: 60_000 },
  },
  {
    title: 'the shorter key window it was queued with',
    queuedWith: { kind: 'with-key', windowMs: 60_000 },
    current: { kind: 'with-key', windowMs: 90_000 },
    rule: { kind: 'with-key', windowMs: 60_000 },
  },
  {
    title: 'the shorter key window of the current rule',
    queuedWith: { kind: 'with-key', windowMs: 90_000 },
    current: { kind: 'with-key', windowMs: 60_000 },
    rule: { kind: 'with-key', windowMs: 60_000 },
  },
  {
    title: 'the rule both agree on',
    queuedWith: { kind: 'repeatable' },
    current: { kind: 'repeatable' },
    rule: { kind: 'repeatable' },
  },
  {
    title: 'no repeat for a send that kept no rule',
    queuedWith: null,
    current: { kind: 'repeatable' },
    rule: { kind: 'never' },
  },
] as const)('it picks $title', (row) => {
  expect(pickRetryRule(row.queuedWith, row.current)).toStrictEqual(row.rule);
});
