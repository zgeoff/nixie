import { expect, test } from 'bun:test';
import { pickLineStep } from './pick-line-step.ts';
import type { LineFacts } from './pick-line-step.ts';

test.each<{ title: string; facts: Partial<LineFacts>; step: ReturnType<typeof pickLineStep> }>([
  { title: 'asks once the turn is 6 seconds old', facts: { nowMs: 56_000 }, step: { kind: 'ask' } },
  {
    title: 'waits while the turn is younger than 6 seconds',
    facts: { nowMs: 55_999 },
    step: { kind: 'wait', untilMs: 56_000 },
  },
  {
    title: 'waits until 15 seconds after the last request',
    facts: { askedAtMs: 90_000 },
    step: { kind: 'wait', untilMs: 105_000 },
  },
  {
    title: 'asks 15 seconds after the last request',
    facts: { askedAtMs: 85_000 },
    step: { kind: 'ask' },
  },
  {
    title: 'waits for new work once it asked about all of it',
    facts: { turn: { changes: 2, askedChanges: 2, isAsking: false } },
    step: { kind: 'wait', untilMs: null },
  },
  {
    title: 'waits while a request is out',
    facts: { turn: { changes: 3, askedChanges: 2, isAsking: true } },
    step: { kind: 'wait', untilMs: null },
  },
  { title: 'shows none while a card waits', facts: { hasCard: true }, step: { kind: 'clear' } },
  {
    title: 'stays quiet once something was forgotten after the turn began',
    facts: { lastForgetSeq: 41, hasCard: true },
    step: { kind: 'stay-quiet' },
  },
])('it $title', (row) => {
  const step = pickLineStep({
    nowMs: 100_000,
    start: { atMs: 50_000, seq: 40 },
    lastForgetSeq: 12,
    hasCard: false,
    turn: { changes: 2, askedChanges: 0, isAsking: false },
    askedAtMs: null,
    ...row.facts,
  });

  expect(step).toStrictEqual(row.step);
});
