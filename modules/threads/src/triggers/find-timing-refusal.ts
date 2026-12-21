import type { NewWait } from '../types.ts';
import type { Refused } from './types.ts';

// The shortest window, and the shortest time to the end, that a wait takes.
const MIN_WAIT_MS = 60_000;

// Why a wait's window or end is refused at nowMs, or null. A wait with no window takes none, so it
// fits any end.
export function findTimingRefusal(
  wait: Pick<NewWait, 'windowMs' | 'untilMs'>,
  nowMs: number,
): Refused | null {
  const leftMs = wait.untilMs === undefined ? null : wait.untilMs - nowMs;

  if (leftMs !== null && leftMs < MIN_WAIT_MS) {
    return {
      kind: 'refused',
      path: 'untilMs',
      reason:
        'That end is less than a minute away. Set an end at least a minute from now, or leave it out.',
    };
  }

  if (wait.windowMs !== undefined && wait.windowMs < MIN_WAIT_MS) {
    return {
      kind: 'refused',
      path: 'windowMs',
      reason:
        'That window is shorter than a minute. Set a window of a minute or more, or leave it out.',
    };
  }

  if (wait.windowMs !== undefined && leftMs !== null && wait.windowMs > leftMs) {
    return {
      kind: 'refused',
      path: 'windowMs',
      reason:
        'That window runs past the end. Set a window no longer than the time to the end, or a later end.',
    };
  }

  return null;
}
