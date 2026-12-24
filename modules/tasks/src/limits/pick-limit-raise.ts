import type { TaskLimits } from '../types.ts';
import { findOverLimit } from './find-over-limit.ts';

interface AskedLimits {
  readonly turns?: number | undefined;
  readonly dollars?: number | undefined;
}

export interface LimitRaiseFacts {
  readonly limits: TaskLimits;
  readonly max: TaskLimits;
}

export type LimitRaise =
  | { readonly kind: 'raised'; readonly limits: TaskLimits }
  | { readonly kind: 'not-raised' }
  | { readonly kind: 'over-limit'; readonly limit: keyof TaskLimits; readonly max: number };

// Raises a run held at a limit. Only the limits asked for are checked against the most, so one that is
// already past it, which was lowered since, never blocks a raise of the other. A meter with no limit has nothing to raise, so a value
// asked for it sets a limit and refuses, as does a value at or below the limit it replaces.
export function pickLimitRaise(facts: LimitRaiseFacts, asked: AskedLimits): LimitRaise {
  const held = facts.limits;
  const limits = { turns: asked.turns ?? held.turns, dollars: asked.dollars ?? held.dollars };

  const isLower = (['turns', 'dollars'] as const).some((meter) => {
    const next = limits[meter];
    const current = held[meter];

    return next !== null && (current === null || next < current);
  });

  if (isLower || (limits.turns === held.turns && limits.dollars === held.dollars)) {
    return { kind: 'not-raised' };
  }

  const over = findOverLimit(asked, facts.max);

  return over === null ? { kind: 'raised', limits } : { kind: 'over-limit', ...over };
}
