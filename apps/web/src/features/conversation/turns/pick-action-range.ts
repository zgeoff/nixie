import type { Turn, TurnWindow } from './types.ts';

export interface ActionRange {
  readonly fromMs: number;
  readonly toMs?: number;
}

// When the turns' tools may have begun, or null when none of them began an action. The newest window
// has no end, so its range stays the same while its turns go on.
export function pickActionRange(turns: readonly Turn[], window: TurnWindow): ActionRange | null {
  if (!turns.some((turn) => turn.tools.some((tool) => tool.actionID !== null))) {
    return null;
  }

  const fromMs = Math.min(...turns.map((turn) => turn.startedAtMs));
  const ends = turns.map((turn) => turn.endedAtMs ?? Number.POSITIVE_INFINITY);
  const toMs = Math.max(...ends) + 1;

  return window.untilMs === undefined || !Number.isFinite(toMs) ? { fromMs } : { fromMs, toMs };
}
