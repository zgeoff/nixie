import type { TaskLimits } from '../types.ts';

export interface AskedLimits {
  readonly turns?: number | undefined;
  readonly dollars?: number | undefined;
}

export interface LimitBounds {
  readonly default: TaskLimits;
  readonly max: TaskLimits;

  // false when the model provider has no prices, so no dollar limit can be kept.
  readonly isPriced: boolean;
}

export type StartLimits =
  | { readonly kind: 'limits'; readonly limits: TaskLimits }
  | { readonly kind: 'over-limit'; readonly limit: keyof TaskLimits; readonly max: number }
  | { readonly kind: 'unpriced' };

// A meter left out takes its default. A meter with no max takes any limit, and a meter with no
// limit passes. A dollar limit needs prices, so it refuses before any request instead of passing
// silently.
export function pickStartLimits(asked: AskedLimits | undefined, bounds: LimitBounds): StartLimits {
  const limits = {
    turns: asked?.turns ?? bounds.default.turns,
    dollars: asked?.dollars ?? bounds.default.dollars,
  };

  const [over] = (['turns', 'dollars'] as const).flatMap((limit) => {
    const value = limits[limit];
    const max = bounds.max[limit];

    return value !== null && max !== null && value > max ? [{ limit, max }] : [];
  });

  if (over !== undefined) {
    return { kind: 'over-limit', ...over };
  }

  if (limits.dollars !== null && !bounds.isPriced) {
    return { kind: 'unpriced' };
  }

  return { kind: 'limits', limits };
}
