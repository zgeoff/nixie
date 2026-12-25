import type { MeterChange, TaskLimits } from '../types.ts';

export interface OverLimit {
  readonly limit: keyof TaskLimits;
  readonly max: number;
}

// The first limit asked for that passes the most the user allows, or null. A meter left out is not
// checked, so a most that was lowered since never blocks another meter. One with no most takes any limit.
export function findOverLimit(asked: MeterChange, max: TaskLimits): OverLimit | null {
  for (const limit of ['turns', 'dollars'] as const) {
    const value = asked[limit] ?? null;
    const most = max[limit];

    if (value !== null && most !== null && value > most) {
      return { limit, max: most };
    }
  }

  return null;
}
