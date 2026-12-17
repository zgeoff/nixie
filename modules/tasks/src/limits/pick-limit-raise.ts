import type { TaskLimits, TaskState } from '../types.ts';
import type { AskedLimits } from './pick-start-limits.ts';

export interface LimitRaiseFacts {
  // null when no task has the ID.
  readonly state: TaskState | null;
  readonly limits: TaskLimits;
  readonly max: TaskLimits;
}

export type LimitRaise =
  | { readonly kind: 'raised'; readonly limits: TaskLimits }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'not-held' }
  | { readonly kind: 'not-raised' }
  | { readonly kind: 'over-limit'; readonly limit: keyof TaskLimits; readonly max: number };

// Only a run held at a limit is raised. A meter with no limit has nothing to raise, so a value
// asked for it sets a limit and refuses, as does a value at or below the limit it replaces.
export function pickLimitRaise(facts: LimitRaiseFacts, asked: AskedLimits): LimitRaise {
  if (facts.state === null) {
    return { kind: 'not-found' };
  }

  if (facts.state !== 'limited') {
    return { kind: 'not-held' };
  }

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

  const [over] = (['turns', 'dollars'] as const).flatMap((limit) => {
    const value = limits[limit];
    const max = facts.max[limit];

    return value !== null && max !== null && value > max ? [{ limit, max }] : [];
  });

  return over === undefined ? { kind: 'raised', limits } : { kind: 'over-limit', ...over };
}
