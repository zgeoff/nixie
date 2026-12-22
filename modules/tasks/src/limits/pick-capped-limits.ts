import type { LimitSettings, TaskLimits } from '../types.ts';

// The limits one run takes as it opens: the user's current default for a meter the task left out, and
// never past the current max.
export function pickCappedLimits(asked: TaskLimits, settings: LimitSettings): TaskLimits {
  return {
    turns: pickCapped(asked.turns ?? settings.default.turns, settings.max.turns),
    dollars: pickCapped(asked.dollars ?? settings.default.dollars, settings.max.dollars),
  };
}

function pickCapped(value: number | null, max: number | null): number | null {
  if (value === null || max === null) {
    return value;
  }

  return Math.min(value, max);
}
