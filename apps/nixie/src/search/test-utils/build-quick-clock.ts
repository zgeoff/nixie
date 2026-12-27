import type { Clock } from '@heynixie/kernel';

// A worker does its work every few seconds in production; a test process waits a few milliseconds
// between rounds, so a kill lands between rounds as it would in a running host.
const ROUND_GAP_MS = 10;

// Longer than any wait between two rounds of one worker that has work to do.
const REAL_WAIT_FROM_MS = 5000;

// A clock that shortens the waits between worker rounds. Once startRealTime runs, as a stop begins,
// every wait takes its real time, so a stop gets the whole budget a host gets, however much of it
// is left.
export function buildQuickClock() {
  const state = { isReal: false };

  const clock: Clock = {
    now: () => Date.now(),
    sleep: (durationMs, signal) =>
      new Promise((resolve) => {
        // a worker whose work ends after the stop began sleeps on a signal that has aborted
        if (signal.aborted) {
          resolve();

          return;
        }

        const waitMs = state.isReal || durationMs >= REAL_WAIT_FROM_MS ? durationMs : ROUND_GAP_MS;

        const timer = setTimeout(() => {
          signal.removeEventListener('abort', onAbort);

          resolve();
        }, waitMs);

        const onAbort = () => {
          clearTimeout(timer);
          resolve();
        };

        signal.addEventListener('abort', onAbort, { once: true });
      }),
  };

  return {
    clock,
    startRealTime: () => {
      state.isReal = true;
    },
  };
}
