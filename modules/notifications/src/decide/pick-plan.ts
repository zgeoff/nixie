import type { CoveredItem, NoticeLevel, WaitingItem } from '../types.ts';
import { buildItemKey } from './build-item-key.ts';
import { hasReworded } from './has-reworded.ts';
import { markItems } from './mark-items.ts';
import { pickHoldUntilMs } from './pick-hold-until-ms.ts';
import type { HoldFacts } from './pick-hold-until-ms.ts';
import type { NoticeState } from './pick-notice-state.ts';

export interface PlanFacts extends HoldFacts, NoticeState {
  readonly items: readonly WaitingItem[];

  // The last count that a browser got, or 0 when none got one.
  readonly toldCount: number;
  readonly delivered: readonly (readonly CoveredItem[])[];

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
    isCountTold: facts.toldCount > 0 || facts.delivered.some((covers) => covers.length > 0),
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

// A new item can change the text at the same count. Keep an alert already on its way from being
// carried into a notice due only to that text change.
function isSilentDue(facts: PlanFacts): boolean {
  const hasNew = pickNew(facts.items, facts.covered).length > 0;
  const waiting = markItems(facts.items, []);

  if (facts.delivered.some((covers) => pickOthers(covers, waiting).length > 0)) {
    return true;
  }

  if (!facts.isAlertPending && hasReworded(facts.items, facts.covered)) {
    return true;
  }

  if (facts.items.length === facts.toldCount) {
    return hasNew && !facts.isAlertPending;
  }

  return (
    hasNew ||
    (facts.toldCount > 0 && (facts.isMissed || pickOthers(facts.covered, waiting).length > 0))
  );
}

function pickOthers(
  covered: readonly CoveredItem[],
  left: readonly CoveredItem[],
): readonly CoveredItem[] {
  const keys = new Set(left.map((item) => buildItemKey(item)));

  return covered.filter((item) => !keys.has(buildItemKey(item)));
}
