import { expect, test } from 'bun:test';
import type { Plan, PlanFacts } from './pick-plan';
import { mergeWindow, pickPlan } from './pick-plan';

function setupTest() {
  const base: PlanFacts = {
    window: { level: 'loud', breaksThrough: false, isNew: true },
    count: 2,
    isStopStanding: false,
    live: null,
    isPresent: false,
    isCallLive: false,
    quietEndMs: null,
    nowMs: 1000,
    recheckMs: 30_000,
  };

  return { base };
}

test.each([
  { title: 'sends a loud notice', facts: {}, expected: { kind: 'send', level: 'loud' } },
  {
    title: 'sends nothing when no item waits any more',
    facts: { count: 0 },
    expected: { kind: 'skip' },
  },
  {
    title: 'sends the stop while it stands, with no item',
    facts: { count: 0, isStopStanding: true },
    expected: { kind: 'send', level: 'loud' },
  },
  {
    title: 'waits a recheck while a client shows nixie',
    facts: { isPresent: true },
    expected: { kind: 'wait', untilMs: 31_000 },
  },
  {
    title: 'waits a recheck while a call is live',
    facts: { isCallLive: true },
    expected: { kind: 'wait', untilMs: 31_000 },
  },
  {
    title: 'waits a recheck while a call is live, in place of replacing the notice on screen',
    facts: {
      isCallLive: true,
      window: { level: 'quiet', breaksThrough: false, isNew: false },
      live: { count: 3, sentence: 'items' },
    },
    expected: { kind: 'wait', untilMs: 31_000 },
  },
  {
    title: 'waits for the end of quiet hours',
    facts: { quietEndMs: 99_000 },
    expected: { kind: 'wait', untilMs: 99_000 },
  },
  {
    title: 'breaks through quiet hours',
    facts: {
      quietEndMs: 99_000,
      window: { level: 'loud', breaksThrough: true, isNew: true },
    },
    expected: { kind: 'send', level: 'loud' },
  },
  {
    title: 'replaces the live notice with a quiet one when the count changes',
    facts: {
      window: { level: 'quiet', breaksThrough: false, isNew: false },
      count: 1,
      live: { count: 2, sentence: 'items' },
    },
    expected: { kind: 'send', level: 'quiet' },
  },
  {
    title: 'replaces the live notice while a client shows nixie',
    facts: {
      window: { level: 'quiet', breaksThrough: false, isNew: false },
      count: 1,
      isPresent: true,
      live: { count: 2, sentence: 'items' },
    },
    expected: { kind: 'send', level: 'quiet' },
  },
  {
    title: 'repeats nothing when the live notice already says it',
    facts: {
      window: { level: 'quiet', breaksThrough: false, isNew: false },
      live: { count: 2, sentence: 'items' },
    },
    expected: { kind: 'skip' },
  },
  {
    title: 'starts a quiet notice for a new item',
    facts: { window: { level: 'quiet', breaksThrough: false, isNew: true } },
    expected: { kind: 'send', level: 'quiet' },
  },
  {
    title: 'waits a recheck to start a notice for a new item while a client shows nixie',
    facts: {
      isPresent: true,
      window: { level: 'quiet', breaksThrough: false, isNew: true },
    },
    expected: { kind: 'wait', untilMs: 31_000 },
  },
  {
    title: 'starts no notice for a new item that went away while a client shows nixie',
    facts: {
      isPresent: true,
      count: 0,
      window: { level: 'quiet', breaksThrough: false, isNew: true },
    },
    expected: { kind: 'skip' },
  },
  {
    title: 'starts no notice for an item that went away',
    facts: { window: { level: 'quiet', breaksThrough: false, isNew: false } },
    expected: { kind: 'skip' },
  },
] satisfies readonly { title: string; facts: Partial<PlanFacts>; expected: Plan }[])(
  '#pickPlan $title',
  (row) => {
    const ctx = setupTest();

    expect(pickPlan({ ...ctx.base, ...row.facts })).toStrictEqual(row.expected);
  },
);

test('#mergeWindow takes the loudest level and any breakthrough', () => {
  const merged = mergeWindow(
    { level: 'quiet', breaksThrough: false, isNew: false },
    { level: 'loud', breaksThrough: true, isNew: true },
  );

  expect(merged).toStrictEqual({ level: 'loud', breaksThrough: true, isNew: true });
});
