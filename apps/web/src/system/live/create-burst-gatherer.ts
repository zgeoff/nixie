import type { StartTimer } from '../utils/start-platform-timer.ts';

export interface BurstGathererOptions<Reader, Event> {
  readonly startTimer: StartTimer;

  // Reads once for the whole burst, whose last event this is.
  readonly read: (reader: Reader, event: Event) => void;
}

export interface BurstGatherer<Reader, Event> {
  readonly add: (reader: Reader, event: Event) => void;

  // Drops the read still to come through the reader, once another read follows its last event.
  readonly remove: (reader: Reader) => void;

  // drops the reads still to come
  readonly stop: () => void;
}

// A burst ends once no event came for this long.
export const burstQuietMs = 200;

// A burst that goes on reads each time this long has passed, and once more after its end.
export const burstLongestMs = 1000;

// Reads through each reader once for a burst of events, after the last of them, so one forget that
// erases a hundred records reads a list once and not a hundred times.
export function createBurstGatherer<Reader, Event>(
  options: BurstGathererOptions<Reader, Event>,
): BurstGatherer<Reader, Event> {
  const latest = new Map<Reader, Event>();

  const timers: { stopQuiet: (() => void) | null; stopLongest: (() => void) | null } = {
    stopQuiet: null,
    stopLongest: null,
  };

  const stopTimers = (): void => {
    timers.stopQuiet?.();
    timers.stopLongest?.();
    timers.stopQuiet = null;
    timers.stopLongest = null;
  };

  const flush = (): void => {
    const due = [...latest];

    stopTimers();

    latest.clear();

    for (const [reader, event] of due) {
      options.read(reader, event);
    }
  };

  return {
    add: (reader, event) => {
      latest.set(reader, event);
      timers.stopQuiet?.();
      timers.stopQuiet = options.startTimer(flush, burstQuietMs);
      timers.stopLongest ??= options.startTimer(flush, burstLongestMs);
    },
    remove: (reader) => {
      latest.delete(reader);
    },
    stop: () => {
      stopTimers();

      latest.clear();
    },
  };
}
