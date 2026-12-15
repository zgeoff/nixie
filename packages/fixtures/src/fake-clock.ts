import type { Clock } from '@heynixie/core';

export interface FakeClock extends Clock {
  advance: (milliseconds: number) => void;
  set: (iso: string) => void;
}

// A clock that moves only when a test or a fixture moves it.
export function fakeClock(startISO: string): FakeClock {
  let nowMs = Date.parse(startISO);

  return {
    now: () => new Date(nowMs),
    advance(milliseconds) {
      nowMs += milliseconds;
    },
    set(iso) {
      nowMs = Date.parse(iso);
    },
  };
}
