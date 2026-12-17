import type { LimitMeter, TaskLimits } from '../types.ts';

export interface MeterUse {
  readonly turns: number;
  readonly dollars: number;
}

// The meter a run has reached, turns first, or null while both have room. A run at its limit
// stops before its next request, so its count may reach the limit and never pass it by more than
// the request already sent.
export function pickReachedMeter(used: MeterUse, limits: TaskLimits): LimitMeter | null {
  if (limits.turns !== null && used.turns >= limits.turns) {
    return 'turns';
  }

  if (limits.dollars !== null && used.dollars >= limits.dollars) {
    return 'dollars';
  }

  return null;
}
