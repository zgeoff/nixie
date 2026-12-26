import { MIN_WAIT_MS } from './constants.ts';
import type { Refused, WaitDraft } from './types.ts';

export interface TimingFacts {
  readonly nowMs: number;

  // When the one thing it waits for comes, or null when that isn't known ahead.
  readonly comesAtMs: number | null;
}

// Why a wait's window or end is refused now, or null. A wait with no window takes none, so it
// fits any end.
export function findTimingRefusal(
  wait: Pick<WaitDraft, 'windowMs' | 'untilMs'>,
  facts: TimingFacts,
): Refused | null {
  const leftMs = wait.untilMs === undefined ? null : wait.untilMs - facts.nowMs;

  if (leftMs !== null && leftMs < MIN_WAIT_MS) {
    return {
      kind: 'refused',
      path: 'untilMs',
      reason:
        'That end is less than a minute away. Set an end at least a minute from now, or leave it out.',
    };
  }

  if (wait.untilMs !== undefined && facts.comesAtMs !== null && facts.comesAtMs >= wait.untilMs) {
    return {
      kind: 'refused',
      path: 'untilMs',
      reason:
        'The trigger ends before what it waits for comes. Set an end after that time, or leave it out.',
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
