import type { CoveredItem, NoticeLevel, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';
import { markItems } from './mark-items.ts';
import { pickHoldUntilMs } from './pick-hold-until-ms.ts';
import type { HoldFacts } from './pick-hold-until-ms.ts';

export interface BrowserCount {
  readonly browserID: string;

  // What its notification shows, or null before the first.
  readonly shownCount: number | null;

  // What it was last told, whether or not that arrived.
  readonly toldCount: number | null;
}

export interface PlanFacts extends HoldFacts {
  readonly items: readonly WaitingItem[];
  readonly covered: readonly CoveredItem[];

  // The covered items that an alert brought and that no browser has got yet, because the push service
  // was busy.
  readonly unheard: readonly CoveredItem[];
  readonly browsers: readonly BrowserCount[];

  // When a round first found something due, or null when none has since the last notice.
  readonly firstDueAtMs: number | null;
  readonly batchMs: number;
}

interface NoticeDraft {
  readonly level: NoticeLevel;
  readonly isUrgent: boolean;
  readonly count: number;
  readonly covers: readonly CoveredItem[];
  readonly browserIDs: readonly string[];
}

export type Plan =
  | { readonly kind: 'nothing-due' }
  | { readonly kind: 'wait'; readonly firstDueAtMs: number; readonly untilMs: number }

  // heldUntilMs: when to look again at a browser that this notice leaves out, or null for none.
  | { readonly kind: 'notify'; readonly notice: NoticeDraft; readonly heldUntilMs: number | null };

// What to tell your browsers now, from what waits and what they were last told.
export function pickPlan(facts: PlanFacts): Plan {
  const asTold = pickDue(facts, markItems(facts.items, facts.covered));

  if (asTold.browsers.length === 0) {
    return { kind: 'nothing-due' };
  }

  // This notice takes the place of a push that still waits for the push service, so it brings what
  // that one would have.
  const marked = markItems(facts.items, pickOthers(facts.covered, facts.unheard));
  const due = pickDue(facts, marked);
  const firstDueAtMs = facts.firstDueAtMs ?? facts.nowMs;

  const looked = due.browsers.map((browser) => ({
    browserID: browser.browserID,
    untilMs: pickHoldUntilMs(facts, {
      level: due.level,
      isUrgent: due.isUrgent,
      showsCount: isShowingCount(browser),
    }),
  }));

  const free = looked.filter((one) => one.untilMs === null);
  const waits = looked.flatMap((one) => (one.untilMs === null ? [] : [one.untilMs]));
  const heldUntilMs = waits.length === 0 ? null : Math.min(...waits);

  if (free.length === 0 && heldUntilMs !== null) {
    return { kind: 'wait', firstDueAtMs, untilMs: heldUntilMs };
  }

  const batchedAtMs = firstDueAtMs + facts.batchMs;

  if (facts.nowMs < batchedAtMs) {
    return { kind: 'wait', firstDueAtMs, untilMs: batchedAtMs };
  }

  return {
    kind: 'notify',
    notice: {
      level: due.level,
      isUrgent: due.isUrgent,
      count: facts.items.length,

      // A browser that is held has still to hear of what is new.
      covers: heldUntilMs === null ? marked : marked.filter((item) => !item.isNew),
      browserIDs: free.map((one) => one.browserID),
    },
    heldUntilMs,
  };
}

interface Due {
  readonly level: NoticeLevel;
  readonly isUrgent: boolean;
  readonly browsers: readonly BrowserCount[];
}

function pickDue(facts: PlanFacts, marked: readonly CoveredItem[]): Due {
  const brought = facts.items.filter((_, index) => marked[index]?.isNew === true);

  if (brought.some((item) => item.level !== 'silent')) {
    return {
      level: 'alert',
      isUrgent: brought.some((item) => item.level === 'urgent'),
      browsers: facts.browsers,
    };
  }

  // With nothing new, only a browser that shows a count hears that it changed.
  return {
    level: 'silent',
    isUrgent: false,
    browsers: facts.browsers.filter(
      (browser) =>
        browser.toldCount !== facts.items.length && (brought.length > 0 || isShowingCount(browser)),
    ),
  };
}

function isShowingCount(browser: BrowserCount): boolean {
  return browser.shownCount !== null && browser.shownCount > 0;
}

function pickOthers(
  covered: readonly CoveredItem[],
  left: readonly CoveredItem[],
): readonly CoveredItem[] {
  const keys = new Set(left.map((item) => buildItemKey(item)));

  return covered.filter((item) => !keys.has(buildItemKey(item)));
}
