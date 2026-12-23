import type { StartTimer } from '../utils/start-platform-timer.ts';

type TimerName = 'look' | 'check' | 'input' | 'lock' | 'keep';

interface LockTimers {
  // Takes the place of the timer of that name.
  readonly start: (name: TimerName, delayMs: number, onTimeout: () => void) => void;
  readonly stop: (name: TimerName) => void;
  readonly stopAll: () => void;
  readonly isStarted: (name: TimerName) => boolean;
}

// The timers of the lock, one of each name. One that ends once the lock is no longer watched does
// nothing.
export function createLockTimers(startTimer: StartTimer, isRunning: () => boolean): LockTimers {
  const timers = new Map<TimerName, () => void>();

  const stop = (name: TimerName): void => {
    timers.get(name)?.();
    timers.delete(name);
  };

  return {
    start: (name, delayMs, onTimeout) => {
      stop(name);

      timers.set(
        name,
        startTimer(() => {
          timers.delete(name);

          if (isRunning()) {
            onTimeout();
          }
        }, delayMs),
      );
    },
    stop,
    stopAll: () => {
      for (const name of timers.keys()) {
        stop(name);
      }
    },
    isStarted: (name) => timers.has(name),
  };
}
