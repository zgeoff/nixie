import type { PlanFacts } from '../decide/pick-plan.ts';
import { BED } from './constants.ts';

// One bed waits and is new, no browser was told a count, nothing holds a push, and the wait for more is
// over.
export function buildPlanFacts(change: Partial<PlanFacts>): PlanFacts {
  return {
    nowMs: 100_000,
    isCallLive: false,
    shownAtMs: null,
    presenceMs: 120_000,
    quietEndMs: null,
    items: [BED],
    covered: [],
    unheard: [],
    isAlertHeld: false,
    isAlertPending: false,
    isMissed: false,
    isToldApart: false,
    toldCount: 0,
    isToldSure: true,
    firstDueAtMs: 70_000,
    batchMs: 30_000,
    ...change,
  };
}
