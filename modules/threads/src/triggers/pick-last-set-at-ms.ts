import { MIN_WAIT_MS } from './constants.ts';
import type { WaitDraft } from './types.ts';

// The last time a wait with this window and end can be set, or null for a wait with no end.
export function pickLastSetAtMs(wait: Pick<WaitDraft, 'windowMs' | 'untilMs'>): number | null {
  return wait.untilMs === undefined
    ? null
    : wait.untilMs - Math.max(MIN_WAIT_MS, wait.windowMs ?? 0);
}
