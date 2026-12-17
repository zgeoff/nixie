import type { OperationName } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';

export interface ReadBatcherOptions {
  readonly startTimer: StartTimer;
  readonly delayMs: number;

  // Reads the operation again, or returns false when a read of it still runs, to try once more
  // after the next delay.
  readonly read: (operation: OperationName) => boolean;
}

export interface ReadBatcher {
  readonly schedule: (operation: OperationName) => void;
  readonly stop: () => void;
}

// Gathers the reads that events ask for, and reads each operation once per delay, so a burst of
// events never cancels a read in flight or reads every page on each event.
export function createReadBatcher(options: ReadBatcherOptions): ReadBatcher {
  const pending = new Set<OperationName>();

  const state: { stopTimer: (() => void) | null } = { stopTimer: null };

  const flush = (): void => {
    state.stopTimer = null;

    const operations = [...pending];

    pending.clear();

    for (const operation of operations) {
      if (!options.read(operation)) {
        schedule(operation);
      }
    }
  };

  const schedule = (operation: OperationName): void => {
    pending.add(operation);

    state.stopTimer ??= options.startTimer(flush, options.delayMs);
  };

  return {
    schedule,
    stop: () => {
      state.stopTimer?.();
      state.stopTimer = null;

      pending.clear();
    },
  };
}
