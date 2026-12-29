import { expect, test } from 'bun:test';
import { buildPlanFacts } from '../test-utils/build-plan-facts.ts';
import { BED, COVERED_BED, COVERED_PATH, GATE, PATH } from '../test-utils/constants.ts';
import { pickPlan } from './pick-plan.ts';
import type { Plan, PlanFacts } from './pick-plan.ts';

test.each([
  { title: 'alerts for a new alert', facts: {}, level: 'alert' },
  {
    title: 'alerts for an item that waits again since a later time',
    facts: { covered: [{ ...COVERED_BED, sinceMs: 50 }] },
    level: 'alert',
  },
  {
    title: 'alerts for a new item that is older than the last notice',
    facts: {
      items: [BED, { ...BED, subject: { type: 'garden.bed', id: 'late' }, sinceMs: 1 }],
      covered: [COVERED_BED],
    },
    level: 'alert',
  },
  {
    title: 'alerts for a new alert that leaves the count as it was told',
    facts: { covered: [COVERED_PATH], toldCount: 1 },
    level: 'alert',
  },
  {
    title: 'starts a silent notice for a new silent item',
    facts: { items: [PATH] },
    level: 'silent',
  },
  {
    title: 'silently replaces the count when an item goes away',
    facts: { covered: [COVERED_BED, COVERED_PATH], toldCount: 2 },
    level: 'silent',
  },
  {
    title: 'silently replaces the count while a page is on screen',
    facts: { covered: [COVERED_BED, COVERED_PATH], toldCount: 2, shownAtMs: 99_000 },
    level: 'silent',
  },
  {
    title: 'silently replaces the count in quiet hours',
    facts: { covered: [COVERED_BED, COVERED_PATH], toldCount: 2, quietEndMs: 900_000 },
    level: 'silent',
  },
  {
    title: 'says that nothing waits once a count was told',
    facts: { items: [], covered: [COVERED_BED], toldCount: 1 },
    level: 'silent',
  },
  {
    title: 'says again what a held notice could not',
    facts: { covered: [COVERED_BED], toldCount: 2, isMissed: true },
    level: 'silent',
  },
  {
    title: 'sends an urgent alert in quiet hours',
    facts: { items: [GATE], quietEndMs: 900_000 },
    level: 'alert',
  },
  {
    title: 'sends a held alert when anything still waits, with nothing new',
    facts: { covered: [COVERED_BED], isAlertHeld: true },
    level: 'alert',
  },
  {
    title: 'sends a held alert when only a silent item waits',
    facts: { items: [PATH], isAlertHeld: true },
    level: 'alert',
  },
] satisfies readonly { title: string; facts: Partial<PlanFacts>; level: 'alert' | 'silent' }[])(
  'it $title',
  (row) => {
    expect(pickPlan(buildPlanFacts(row.facts))).toMatchObject({
      kind: 'notify',
      notice: { level: row.level },
    });
  },
);

test.each([
  { title: 'a covered item brings nothing new', facts: { covered: [COVERED_BED] } },
  {
    title: 'a covered silent item leaves the notice as it was told',
    facts: { items: [PATH], covered: [COVERED_PATH], toldCount: 1 },
  },
  {
    title: 'a same-count silent replacement would carry an alert still on its way',
    facts: {
      items: [PATH],
      covered: [{ ...COVERED_BED, isNew: true }],
      unheard: [{ ...COVERED_BED, isNew: true }],
      isAlertPending: true,
      toldCount: 1,
    },
  },
  {
    title: 'an item went away and no count was told',
    facts: { covered: [COVERED_BED, COVERED_PATH] },
  },
  {
    title: 'nothing waits any more and no count was told',
    facts: { items: [], covered: [COVERED_BED] },
  },
  {
    title: 'a silent push of this count failed',
    facts: { covered: [COVERED_BED], toldCount: 2 },
  },
  {
    title: 'an alert is still on its way and nothing else changed',
    facts: {
      covered: [{ ...COVERED_BED, isNew: true }],
      unheard: [{ ...COVERED_BED, isNew: true }],
      isAlertPending: true,
    },
  },
] satisfies readonly { title: string; facts: Partial<PlanFacts> }[])(
  'it has nothing to tell when $title',
  (row) => {
    expect(pickPlan(buildPlanFacts(row.facts))).toStrictEqual({ kind: 'nothing-due' });
  },
);

test.each([
  { title: 'no count was told', facts: { items: [], isAlertHeld: true } },
  { title: 'a count was told', facts: { items: [], isAlertHeld: true, toldCount: 1 } },
])('it drops a held alert once nothing waits when $title', (row) => {
  expect(pickPlan(buildPlanFacts(row.facts))).toStrictEqual({ kind: 'drop-held' });
});

test.each([
  {
    title: 'for more, from the first round that found something',
    facts: { firstDueAtMs: 90_000 },
    plan: { kind: 'wait', firstDueAtMs: 90_000, untilMs: 120_000, startsHold: false },
  },
  {
    title: 'for more, from now when no round had found something',
    facts: { firstDueAtMs: null },
    plan: { kind: 'wait', firstDueAtMs: 100_000, untilMs: 130_000, startsHold: false },
  },
  {
    title: 'half a minute at a time while a call is live',
    facts: { isCallLive: true, items: [GATE] },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 130_000, startsHold: true },
  },
  {
    title: 'half a minute at a time to replace a count while a call is live',
    facts: { isCallLive: true, items: [], covered: [COVERED_BED], toldCount: 1 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 130_000, startsHold: false },
  },
  {
    title: 'until the wait after a page was last on screen is over',
    facts: { shownAtMs: 99_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 219_000, startsHold: true },
  },
  {
    title: 'for the page to go to start a silent notice',
    facts: { shownAtMs: 99_000, items: [PATH] },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 219_000, startsHold: false },
  },
  {
    title: 'for the page to go with an urgent item too',
    facts: { shownAtMs: 99_000, items: [GATE], quietEndMs: 900_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 219_000, startsHold: true },
  },
  {
    title: 'for quiet hours to end',
    facts: { quietEndMs: 900_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 900_000, startsHold: true },
  },
  {
    title: 'for quiet hours to end with an alert that a round already held',
    facts: { quietEndMs: 900_000, isAlertHeld: true },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 900_000, startsHold: false },
  },
] satisfies readonly { title: string; facts: Partial<PlanFacts>; plan: Plan }[])(
  'it waits $title',
  (row) => {
    expect(pickPlan(buildPlanFacts(row.facts))).toStrictEqual(row.plan);
  },
);

test('it alerts again for what no browser has got yet, once something else changes', () => {
  const plan = pickPlan(
    buildPlanFacts({
      covered: [{ ...COVERED_BED, isNew: true }, COVERED_PATH],
      unheard: [{ ...COVERED_BED, isNew: true }],
      isAlertPending: true,
      toldCount: 2,
    }),
  );

  expect(plan).toStrictEqual({
    kind: 'notify',
    notice: {
      level: 'alert',
      isUrgent: false,
      count: 1,
      covers: [{ ...COVERED_BED, isNew: true }],
    },
  });
});

test('it silently replaces a waiting item when the count stays the same', () => {
  const plan = pickPlan(
    buildPlanFacts({ items: [PATH], covered: [COVERED_BED], toldCount: 1, quietEndMs: 900_000 }),
  );

  expect(plan).toStrictEqual({
    kind: 'notify',
    notice: {
      level: 'silent',
      isUrgent: false,
      count: 1,
      covers: [{ ...COVERED_PATH, isNew: true }],
    },
  });
});

test('it covers all that waits, and marks what is new', () => {
  const plan = pickPlan(buildPlanFacts({ items: [BED, PATH], covered: [COVERED_PATH] }));

  expect(plan).toStrictEqual({
    kind: 'notify',
    notice: {
      level: 'alert',
      isUrgent: false,
      count: 2,
      covers: [{ ...COVERED_BED, isNew: true }, COVERED_PATH],
    },
  });
});
