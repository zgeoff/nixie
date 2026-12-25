import type { CoveredItem, NoticeLevel, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';
import { markItems } from './mark-items.ts';
import { pickHoldUntilMs } from './pick-hold-until-ms.ts';
import type { HoldFacts } from './pick-hold-until-ms.ts';
import type { NoticeState } from './pick-notice-state.ts';

export interface PlanFacts extends HoldFacts, NoticeState {
  readonly items: readonly WaitingItem[];

  // The last count that a browser got, or 0 when none got one.
  readonly toldCount: number;

  // Whether every browser that got a count shows this one. A push that may have arrived, or that was
  // counted again before it went, leaves it open.
  readonly isToldSure: boolean;

  // When a round first found something due, or null when none has since the last notice.
  readonly firstDueAtMs: number | null;
  readonly batchMs: number;
}

interface NoticeDraft {
  readonly level: NoticeLevel;
  readonly isUrgent: boolean;
  readonly count: number;
  readonly covers: readonly CoveredItem[];
}

export type Plan =
  | { readonly kind: 'nothing-due' }

  // The alert that was held has nothing left to tell of.
  | { readonly kind: 'drop-held' }
  | {
      readonly kind: 'wait';
      readonly firstDueAtMs: number;
      readonly untilMs: number;

      // Whether this is the first round that holds an alert.
      readonly startsHold: boolean;
    }
  | { readonly kind: 'notify'; readonly notice: NoticeDraft };

// What to tell your browsers now, from what waits and what they were last told.
export function pickPlan(facts: PlanFacts): Plan {
  const count = facts.items.length;

  if (facts.isAlertHeld && count === 0) {
    return { kind: 'drop-held' };
  }

  const isNewAlert = pickNew(facts.items, facts.covered).some((item) => item.level !== 'silent');

  if (!isNewAlert && !facts.isAlertHeld && !isSilentDue(facts)) {
    return { kind: 'nothing-due' };
  }

  // This notice takes the place of a push that still waits for the push service, so it brings what
  // that one would have, as loud as that one.
  const told = pickOthers(facts.covered, facts.unheard);
  const isAlert = count > 0 && (isNewAlert || facts.isAlertHeld || facts.isAlertPending);
  const level = isAlert ? 'alert' : 'silent';
  const isUrgent = isAlert && pickNew(facts.items, told).some((item) => item.level === 'urgent');
  const firstDueAtMs = facts.firstDueAtMs ?? facts.nowMs;

  const heldUntilMs = pickHoldUntilMs(facts, {
    level,
    isUrgent,
    isCountTold: facts.toldCount > 0,
  });

  if (heldUntilMs !== null) {
    return {
      kind: 'wait',
      firstDueAtMs,
      untilMs: heldUntilMs,
      startsHold: isNewAlert && !facts.isAlertHeld,
    };
  }

  const batchedAtMs = firstDueAtMs + facts.batchMs;

  if (facts.nowMs < batchedAtMs) {
    return { kind: 'wait', firstDueAtMs, untilMs: batchedAtMs, startsHold: false };
  }

  return {
    kind: 'notify',
    notice: { level, isUrgent, count, covers: markItems(facts.items, told) },
  };
}

function pickNew(
  items: readonly WaitingItem[],
  covered: readonly CoveredItem[],
): readonly WaitingItem[] {
  const marked = markItems(items, covered);

  return items.filter((_, index) => marked[index]?.isNew === true);
}

// Whether a silent notice has something to say. With nothing new, one only replaces a count that you
// were told, and only once something went since the last notice, so a push that a push service refuses
// is never repeated.
function isSilentDue(facts: PlanFacts): boolean {
  const isOther = facts.items.length !== facts.toldCount;

  if (facts.isToldSure && !isOther) {
    return false;
  }

  return (
    pickNew(facts.items, facts.covered).length > 0 ||
    (facts.toldCount > 0 &&
      (facts.isMissed || (facts.isToldApart && isOther) || hasItemGone(facts)))
  );
}

function hasItemGone(facts: PlanFacts): boolean {
  const waiting = markItems(facts.items, []);

  return pickOthers(facts.covered, waiting).length > 0;
}

function pickOthers(
  covered: readonly CoveredItem[],
  left: readonly CoveredItem[],
): readonly CoveredItem[] {
  const keys = new Set(left.map((item) => buildItemKey(item)));

  return covered.filter((item) => !keys.has(buildItemKey(item)));
}
