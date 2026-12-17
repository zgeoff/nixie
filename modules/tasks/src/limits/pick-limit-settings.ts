import type { LimitSettings, MeterChange, TaskLimits } from '../types.ts';

export interface LimitChange {
  readonly default?: MeterChange | undefined;
  readonly max?: MeterChange | undefined;
}

export type PickedLimitSettings =
  | { readonly kind: 'limits'; readonly limits: LimitSettings }
  | { readonly kind: 'over-max'; readonly limit: keyof TaskLimits; readonly max: number };

// Applies a change over the current limits: a meter left out keeps its value, and null clears it.
// A default above its max refuses the whole change, so no limit lands half-set.
export function pickLimitSettings(
  current: LimitSettings,
  change: LimitChange,
): PickedLimitSettings {
  const limits = {
    default: toChangedMeters(current.default, change.default),
    max: toChangedMeters(current.max, change.max),
  };

  const [over] = (['turns', 'dollars'] as const).flatMap((limit) => {
    const value = limits.default[limit];
    const max = limits.max[limit];

    return value !== null && max !== null && value > max ? [{ limit, max }] : [];
  });

  return over === undefined ? { kind: 'limits', limits } : { kind: 'over-max', ...over };
}

function toChangedMeters(current: TaskLimits, change: MeterChange | undefined): TaskLimits {
  return {
    turns: change?.turns === undefined ? current.turns : change.turns,
    dollars: change?.dollars === undefined ? current.dollars : change.dollars,
  };
}
