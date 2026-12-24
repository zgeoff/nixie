import { MIN_WAIT_MS } from './constants.ts';
import type { WaitDraft } from './types.ts';

// The first time at which the end is too near for the wait to be set, or null for a wait with no end.
export function pickEndTooNearAtMs(wait: Pick<WaitDraft, 'windowMs' | 'untilMs'>): number | null {
  // A wait with exactly its shortest time left can still be set.
  return wait.untilMs === undefined
    ? null
    : wait.untilMs - Math.max(MIN_WAIT_MS, wait.windowMs ?? 0) + 1;
}
