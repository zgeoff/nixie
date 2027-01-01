import type { Clock } from '../types.ts';
import { openManualClock } from './open-manual-clock.ts';

export interface ManualClock extends Clock {
  readonly advance: (durationMs: number) => void;

  // Sets the time back, as a time sync does. A sleeper still sleeps for as long as it asked to.
  readonly setBack: (durationMs: number) => void;
}

// Time moves only when a test advances it. advance wakes each sleeper whose time has come, so a
// worker does its work after the test moves the clock past its interval.
export function manualClock(startMs: number): ManualClock {
  return openManualClock(startMs).clock;
}
