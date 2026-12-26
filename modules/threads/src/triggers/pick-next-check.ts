import { ENDED_WAIT_KEPT_MS } from '../constants.ts';
import type { WaitRow } from './types.ts';

export type CheckedWait = Pick<WaitRow, 'until_ms' | 'gone_since_ms' | 'broken'>;

// When a check of the waits next has something to do, or null: the time a trigger has been gone for
// long enough to tell, and the time a wait past its end goes.
export function pickNextCheck(waits: readonly CheckedWait[], sourceGoneMs: number): number | null {
  const times = waits.flatMap((wait) => {
    const goesAtMs = wait.until_ms === null ? [] : [wait.until_ms + ENDED_WAIT_KEPT_MS];
    const toldAtMs = pickToldAtMs(wait, sourceGoneMs);

    return toldAtMs === null ? goesAtMs : [...goesAtMs, toldAtMs];
  });

  return times.length === 0 ? null : Math.min(...times);
}

// Nobody is told of a wait that is marked already, or whose end comes first.
function pickToldAtMs(wait: CheckedWait, sourceGoneMs: number): number | null {
  if (wait.gone_since_ms === null || wait.broken !== null) {
    return null;
  }

  const atMs = wait.gone_since_ms + sourceGoneMs;

  return wait.until_ms !== null && wait.until_ms <= atMs ? null : atMs;
}
