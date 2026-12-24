import { expect, test } from 'bun:test';
import { buildPlanFacts } from '../test-utils/build-plan-facts.ts';
import {
  BED,
  COVERED_BED,
  COVERED_PATH,
  DESK,
  GATE,
  PATH,
  PHONE,
} from '../test-utils/constants.ts';
import { pickPlan } from './pick-plan.ts';
import type { Plan, PlanFacts } from './pick-plan.ts';

test.each([
  {
    title: 'alerts every browser for a new alert, whatever each one shows',
    facts: {},
    level: 'alert',
    browserIDs: ['phone', 'desk'],
  },
  {
    title: 'alerts for an item that waits again since a later time',
    facts: { covered: [{ ...COVERED_BED, sinceMs: 50 }] },
    level: 'alert',
    browserIDs: ['phone', 'desk'],
  },
  {
    title: 'alerts for a new item that is older than the last notice',
    facts: {
      items: [BED, { ...BED, subject: { type: 'garden.bed', id: 'late' }, sinceMs: 1 }],
      covered: [COVERED_BED],
    },
    level: 'alert',
    browserIDs: ['phone', 'desk'],
  },
  {
    title: 'silently tells every browser that was not told this count of a new silent item',
    facts: { items: [PATH] },
    level: 'silent',
    browserIDs: ['phone', 'desk'],
  },
  {
    title: 'silently replaces the count on the browser that shows one when an item goes away',
    facts: { covered: [COVERED_BED, COVERED_PATH] },
    level: 'silent',
    browserIDs: ['desk'],
  },
  {
    title: 'silently replaces a count while a page is on screen',
    facts: { covered: [COVERED_BED], shownAtMs: 99_000 },
    level: 'silent',
    browserIDs: ['desk'],
  },
  {
    title: 'silently replaces a count in quiet hours',
    facts: { covered: [COVERED_BED], quietEndMs: 900_000 },
    level: 'silent',
    browserIDs: ['desk'],
  },
  {
    title: 'says that nothing waits on the browser that shows a count',
    facts: { items: [], covered: [COVERED_BED] },
    level: 'silent',
    browserIDs: ['desk'],
  },
  {
    title: 'sends an urgent alert in quiet hours',
    facts: { items: [GATE], quietEndMs: 900_000 },
    level: 'alert',
    browserIDs: ['phone', 'desk'],
  },
] as const)('it $title', (row) => {
  expect(pickPlan(buildPlanFacts(row.facts))).toMatchObject({
    kind: 'notify',
    notice: { level: row.level, browserIDs: row.browserIDs },
    heldUntilMs: null,
  });
});

test.each([
  {
    title: 'a covered item brings nothing new',
    facts: { covered: [COVERED_BED], browsers: [PHONE] },
  },
  {
    title: 'a silent item leaves the count as each browser was told it',
    facts: { items: [PATH], browsers: [{ ...DESK, shownCount: 1, toldCount: 1 }] },
  },
  {
    title: 'a browser never got a count and nothing waits any more',
    facts: { items: [], covered: [COVERED_BED], browsers: [PHONE] },
  },
  {
    title: 'a silent push that failed had said this count',
    facts: { covered: [COVERED_BED], browsers: [{ ...DESK, toldCount: 1 }] },
  },
  {
    title: 'an alert is still on its way and nothing else changed',
    facts: {
      covered: [COVERED_BED],
      unheard: [{ ...COVERED_BED, isNew: true }],
      browsers: [{ ...DESK, toldCount: 1 }],
    },
  },
  { title: 'no browser is on', facts: { browsers: [] } },
])('it has nothing to tell when $title', (row) => {
  expect(pickPlan(buildPlanFacts(row.facts))).toStrictEqual({ kind: 'nothing-due' });
});

test.each([
  {
    title: 'for more, from the first round that found something',
    facts: { firstDueAtMs: 90_000 },
    plan: { kind: 'wait', firstDueAtMs: 90_000, untilMs: 120_000 },
  },
  {
    title: 'for more, from now when no round had found something',
    facts: { firstDueAtMs: null },
    plan: { kind: 'wait', firstDueAtMs: 100_000, untilMs: 130_000 },
  },
  {
    title: 'half a minute at a time while a call is live',
    facts: { isCallLive: true, items: [GATE] },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 130_000 },
  },
  {
    title: 'until the wait after a page was last on screen is over',
    facts: { shownAtMs: 99_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 219_000 },
  },
  {
    title: 'for the page to go with an urgent item too',
    facts: { shownAtMs: 99_000, items: [GATE], quietEndMs: 900_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 219_000 },
  },
  {
    title: 'for quiet hours to end',
    facts: { quietEndMs: 900_000 },
    plan: { kind: 'wait', firstDueAtMs: 70_000, untilMs: 900_000 },
  },
] satisfies readonly { title: string; facts: Partial<PlanFacts>; plan: Plan }[])(
  'it waits $title',
  (row) => {
    expect(pickPlan(buildPlanFacts(row.facts))).toStrictEqual(row.plan);
  },
);

test('it leaves a new silent item uncovered when a page on screen holds one browser back', () => {
  const plan = pickPlan(
    buildPlanFacts({
      items: [BED, PATH],
      covered: [COVERED_BED],
      shownAtMs: 99_000,
      browsers: [PHONE, { ...DESK, shownCount: 1, toldCount: 1 }],
    }),
  );

  expect(plan).toStrictEqual({
    kind: 'notify',
    notice: {
      level: 'silent',
      isUrgent: false,
      count: 2,
      covers: [COVERED_BED],
      browserIDs: ['desk'],
    },
    heldUntilMs: 219_000,
  });
});

test('it alerts again for what no browser has got yet, once something else changes', () => {
  const plan = pickPlan(
    buildPlanFacts({
      covered: [COVERED_BED, COVERED_PATH],
      unheard: [{ ...COVERED_BED, isNew: true }],
      browsers: [DESK],
    }),
  );

  expect(plan).toStrictEqual({
    kind: 'notify',
    notice: {
      level: 'alert',
      isUrgent: false,
      count: 1,
      covers: [{ ...COVERED_BED, isNew: true }],
      browserIDs: ['desk'],
    },
    heldUntilMs: null,
  });
});

test('it covers all that waits when no browser is held', () => {
  const plan = pickPlan(buildPlanFacts({ items: [BED, PATH], covered: [COVERED_PATH] }));

  expect(plan).toMatchObject({
    notice: { count: 2, isUrgent: false, covers: [{ ...COVERED_BED, isNew: true }, COVERED_PATH] },
  });
});
