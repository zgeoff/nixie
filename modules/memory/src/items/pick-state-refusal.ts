import type { MemoryRefusal } from '../types.ts';

export type StateChange = 'retire' | 'restore';

export interface StateFacts {
  readonly shortID: string;
  readonly state: 'active' | 'retired';
  readonly untilMs: number | null;
}

// Why the item can't move to the state, or null when it can. A restored pinned item rejoins the
// pinned core, which its caller checks.
export function pickStateRefusal(
  change: StateChange,
  item: StateFacts,
  nowMs: number,
): MemoryRefusal | null {
  if (change === 'retire') {
    return item.state === 'active'
      ? null
      : { code: 'NOT_ACTIVE', message: `Item ${item.shortID} is already retired.` };
  }

  if (item.state !== 'retired') {
    return { code: 'NOT_RETIRED', message: `Item ${item.shortID} is not retired.` };
  }

  if (item.untilMs !== null && item.untilMs <= nowMs) {
    return {
      code: 'UNTIL_PASSED',
      message: `Item ${item.shortID} has passed its end time. Set a later until with memory_edit, then restore it.`,
    };
  }

  return null;
}
