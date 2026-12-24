import type { LimitSettings, TaskLimits } from '../types.ts';

export interface AskedLimits {
  readonly turns?: number | undefined;
  readonly dollars?: number | undefined;
}

export type StartLimits =
  | { readonly kind: 'limits'; readonly limits: TaskLimits }
  | { readonly kind: 'over-limit'; readonly limit: keyof TaskLimits; readonly max: number };

// A meter left out takes its default. A meter with no max takes any limit, and a meter with no limit
// passes.
export function pickStartLimits(
  asked: AskedLimits | undefined,
  settings: LimitSettings,
): StartLimits {
  const limits = {
    turns: asked?.turns ?? settings.default.turns,
    dollars: asked?.dollars ?? settings.default.dollars,
  };

  const [over] = (['turns', 'dollars'] as const).flatMap((limit) => {
    const value = limits[limit];
    const max = settings.max[limit];

    return value !== null && max !== null && value > max ? [{ limit, max }] : [];
  });

  return over === undefined ? { kind: 'limits', limits } : { kind: 'over-limit', ...over };
}
