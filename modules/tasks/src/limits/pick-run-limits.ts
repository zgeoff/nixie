import type { TaskLimits } from '../types.ts';
import type { LimitBounds } from './pick-start-limits.ts';

export type RunLimits =
  | { readonly kind: 'limits'; readonly limits: TaskLimits }
  | { readonly kind: 'unpriced' };

// A job's run takes the owner's limits in force when it opens: the current default for a meter the
// job left out, capped by the current max. A dollar limit needs prices, so a run that would have
// one waits instead of running unmetered.
export function pickRunLimits(job: TaskLimits, bounds: LimitBounds): RunLimits {
  const limits = {
    turns: pickCapped(job.turns ?? bounds.default.turns, bounds.max.turns),
    dollars: pickCapped(job.dollars ?? bounds.default.dollars, bounds.max.dollars),
  };

  if (limits.dollars !== null && !bounds.isPriced) {
    return { kind: 'unpriced' };
  }

  return { kind: 'limits', limits };
}

function pickCapped(value: number | null, max: number | null): number | null {
  if (value === null || max === null) {
    return value;
  }

  return Math.min(value, max);
}
