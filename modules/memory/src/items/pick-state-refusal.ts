import type { MemoryRefusal } from '../types.ts';

export type StateChange = 'retire' | 'restore';

export interface StateFacts {
  readonly shortID: string;
  readonly state: 'active' | 'retired';
}

// Why the item can't move to the state, or null when it can. A restored pinned item rejoins the
// pinned core, which its caller checks.
export function pickStateRefusal(change: StateChange, item: StateFacts): MemoryRefusal | null {
  if (change === 'retire') {
    return item.state === 'active'
      ? null
      : { kind: 'not-active', message: `Item ${item.shortID} is already retired.` };
  }

  return item.state === 'retired'
    ? null
    : { kind: 'not-retired', message: `Item ${item.shortID} is not retired.` };
}
