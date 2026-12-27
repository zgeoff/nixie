import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import type { LiveEvent, OperationName, PageView, WireEvent } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { ERASED_EVENT_KIND } from './constants.ts';
import { createBurstGatherer } from './create-burst-gatherer.ts';
import type { ShowSenderOptions } from './create-show-sender.ts';
import { createShowSender } from './create-show-sender.ts';
import { isRoutineEvent } from './is-routine-event.ts';
import type { FollowLive, SubscribeToWake } from './run-live-connection.ts';
import { runLiveConnection } from './run-live-connection.ts';
import { waitForDelay } from './wait-for-delay.ts';

// Something the page reads again whenever it may have missed a change.
interface LiveReader {
  // the operation it reads through, which the buttons that act on what it brings wait for
  readonly operation: OperationName;

  // whether the event may change what it reads
  readonly shouldRead: (event: WireEvent) => boolean;

  readonly shouldBatch?: (event: WireEvent) => boolean;
  readonly isReading?: () => boolean;

  // Reads again after the event, or for null after changes that no event told of, and answers once the
  // read ends whether the page now shows what nixie holds. It starts no further request once the signal
  // aborts.
  readonly read: (event: WireEvent | null, signal: AbortSignal) => Promise<boolean>;

  // Runs at once on each erase, to drop words that the erase may have taken. One forget can erase a
  // hundred records, so a reader with this reads once after the last of them. One without it reads on
  // each erase.
  readonly dropErased?: () => void;

  // The page may have missed an erase while the stream was away.
  readonly dropOld?: () => void;
}

// The operations whose reads may still show an old state, or 'all' from when the page leaves the
// screen until it begins to read again.
export type LateOperations = 'all' | readonly OperationName[];

export interface LiveFeed {
  // keeps the stream open until the returned function runs
  readonly retain: () => () => void;

  // sends each event to the listener until the returned function runs
  readonly subscribe: (onEvent: (event: LiveEvent) => void) => () => void;

  // reads through the reader as the stream opens, on its events and in each fallback round, until the
  // returned function runs
  readonly addReader: (reader: LiveReader) => () => void;

  // tells nixie that the page shows the thread, until the returned function runs
  readonly showThread: (threadID: string) => () => void;
  readonly isAvailable: () => boolean;
  readonly subscribeToAvailability: (onChange: () => void) => () => void;
  readonly collectLateOperations: () => LateOperations;
  readonly subscribeToLateOperations: (onChange: () => void) => () => void;
}

export interface LiveFeedOptions {
  readonly follow: FollowLive;
  readonly show: ShowSenderOptions['show'];
  readonly lock: ShowSenderOptions['lock'];
  readonly startTimer: StartTimer;

  // the readers that every page has
  readonly readers: readonly LiveReader[];
  readonly page: PageView;
  readonly onRefused: () => void;
  readonly onLocked: () => void;
  readonly subscribeToWake: SubscribeToWake;
}

const unavailableAfterFailures = 3;

interface FeedState {
  retained: number;
  controller: AbortController | null;
  isAvailable: boolean;
  stopFallback: (() => void) | null;
  stopSender: () => void;

  // whether the page left the screen and has not begun to read again since
  isBehind: boolean;

  // aborts as the page leaves the screen
  reading: AbortController;
}

// The one stream of a tab, open while any page retains it and the tab is on screen. A first open or a
// reconnect reads every watched read again, because a change committed while the stream was away
// reached no listener.
export function createLiveFeed(options: LiveFeedOptions): LiveFeed {
  const state: FeedState = {
    retained: 0,
    controller: null,
    isAvailable: true,
    stopFallback: null,
    stopSender: () => {},
    isBehind: !options.page.isShown(),
    reading: new AbortController(),
  };

  const sender = createShowSender(options);

  const listeners = new Set<(event: LiveEvent) => void>();
  const readers = new Set(options.readers);
  const availabilityListeners = new Set<() => void>();
  const lateListeners = new Set<() => void>();

  // Readers awaiting a good read after a return or an erase. A burst of erases has no try yet.
  const lateReaders = new Map<LiveReader, AbortController | null>();

  const notifyLate = (): void => {
    for (const listener of lateListeners) {
      listener();
    }
  };

  // Only the latest read of a late reader counts, because it may replace one that then ends early. One
  // that fails tries again, because the page still shows an old state.
  const startLateRead = async (reader: LiveReader, event: WireEvent | null): Promise<void> => {
    const controller = new AbortController();

    const signal = controller.signal;

    lateReaders.get(reader)?.abort();
    lateReaders.set(reader, controller);

    let isCurrent = await reader.read(event, signal);

    for (let failures = 0; !isCurrent && !signal.aborted; failures += 1) {
      await waitForDelay(pickRetryDelay(failures), options.startTimer, signal);

      if (!signal.aborted) {
        isCurrent = await reader.read(event, signal);
      }
    }

    if (!signal.aborted) {
      lateReaders.delete(reader);

      notifyLate();
    }
  };

  const startRead = (reader: LiveReader, event: WireEvent | null, isLate: boolean): void => {
    if (isLate) {
      void startLateRead(reader, event);
    } else {
      void reader.read(event, state.reading.signal);
    }
  };

  const gatherer = createBurstGatherer<LiveReader, WireEvent | null>({
    startTimer: options.startTimer,
    read: (reader, event) => {
      if (reader.isReading?.()) {
        gatherer.add(reader, event);
      } else {
        startRead(reader, event, lateReaders.has(reader));
      }
    },
  });

  const handleEvent = (reader: LiveReader, event: WireEvent): void => {
    if (event.eventKind !== ERASED_EVENT_KIND && reader.shouldBatch?.(event)) {
      // A change while catching up still needs the full read, including earlier pages.
      if (lateReaders.has(reader)) {
        lateReaders.get(reader)?.abort();
        lateReaders.set(reader, null);
        gatherer.add(reader, null);
      } else {
        gatherer.add(reader, event);
      }

      return;
    }

    if (event.eventKind !== ERASED_EVENT_KIND || reader.dropErased === undefined) {
      // This read follows each erase so far, so none of them needs one of its own.
      gatherer.remove(reader);

      startRead(reader, event, lateReaders.has(reader));

      return;
    }

    reader.dropErased();

    // The read on its way may hold the state from before the erase, so it no longer counts, and the
    // reader stays late until the read that follows the burst.
    lateReaders.get(reader)?.abort();
    lateReaders.set(reader, null);
    gatherer.add(reader, event);
  };

  const startRound = (): void => {
    gatherer.stop();

    const wasBehind = state.isBehind;

    state.isBehind = false;

    for (const reader of readers) {
      reader.dropOld?.();
      startRead(reader, null, wasBehind || lateReaders.has(reader));
    }

    if (wasBehind) {
      notifyLate();
    }
  };

  const stopReads = (): void => {
    gatherer.stop();
    state.reading.abort();

    state.reading = new AbortController();

    for (const controller of lateReaders.values()) {
      controller?.abort();
    }

    lateReaders.clear();
  };

  const setAvailable = (isAvailable: boolean): void => {
    if (state.isAvailable === isAvailable) {
      return;
    }

    state.isAvailable = isAvailable;

    for (const listener of availabilityListeners) {
      listener();
    }

    if (isAvailable) {
      state.stopFallback?.();
      state.stopFallback = null;
    } else {
      state.stopFallback = startFallback(options.startTimer, startRound);

      startRound();
    }
  };

  const open = (): void => {
    const controller = new AbortController();

    state.controller = controller;
    state.stopSender = sender.start();

    void runLiveConnection({
      follow: options.follow,
      signal: controller.signal,
      startTimer: options.startTimer,
      page: options.page,
      onHidden: () => {
        sender.updateFeed(null);

        stopReads();

        state.isBehind = true;

        // The fallback reads stop with the page off screen. The next failed attempt after its return
        // starts them again.
        setAvailable(true);
        notifyLate();
      },
      onOpened: (feedID) => {
        sender.updateFeed(feedID);

        setAvailable(true);
        startRound();
      },
      onEnded: () => {
        sender.updateFeed(null);
      },
      onEvent: (event) => {
        if (event.kind === 'event' && !isRoutineEvent(event.event)) {
          for (const reader of readers) {
            if (reader.shouldRead(event.event)) {
              handleEvent(reader, event.event);
            }
          }

          if (event.event.eventKind === ERASED_EVENT_KIND) {
            notifyLate();
          }
        }

        for (const listener of listeners) {
          listener(event);
        }
      },
      onAttempt: (failures) => {
        if (failures >= unavailableAfterFailures) {
          setAvailable(false);
        }
      },
      onSilent: () => {
        setAvailable(false);
      },
      onRefused: options.onRefused,
      onLocked: options.onLocked,
      subscribeToWake: options.subscribeToWake,
    });
  };

  const close = (): void => {
    state.controller?.abort();
    state.controller = null;

    state.stopSender();
    sender.updateFeed(null);
    state.stopFallback?.();
    state.stopFallback = null;
    state.isAvailable = true;

    stopReads();
  };

  return {
    retain: () => {
      const hold = { isHeld: true };

      state.retained += 1;

      if (state.controller === null) {
        open();
      }

      return () => {
        if (!hold.isHeld) {
          return;
        }

        hold.isHeld = false;
        state.retained -= 1;

        if (state.retained === 0) {
          close();
        }
      };
    },
    subscribe: (onEvent) => {
      listeners.add(onEvent);

      return () => {
        listeners.delete(onEvent);
      };
    },
    addReader: (reader) => {
      readers.add(reader);

      return () => {
        gatherer.remove(reader);
        readers.delete(reader);
        lateReaders.get(reader)?.abort();

        if (lateReaders.delete(reader)) {
          notifyLate();
        }
      };
    },
    showThread: sender.addThread,
    isAvailable: () => state.isAvailable,
    subscribeToAvailability: (onChange) => {
      availabilityListeners.add(onChange);

      return () => {
        availabilityListeners.delete(onChange);
      };
    },
    collectLateOperations: () =>
      state.isBehind ? 'all' : [...lateReaders.keys()].map((reader) => reader.operation),
    subscribeToLateOperations: (onChange) => {
      lateListeners.add(onChange);

      return () => {
        lateListeners.delete(onChange);
      };
    },
  };
}

// While live updates are unavailable, the client reads everything again on this period.
export const liveFallbackMs = 60_000;

// Starts a round of reads each period until the returned function stops it.
function startFallback(startTimer: StartTimer, startRound: () => void): () => void {
  const state = { stop: (): void => {}, isStopped: false };

  const arm = (): void => {
    state.stop = startTimer(() => {
      if (state.isStopped) {
        return;
      }

      startRound();
      arm();
    }, liveFallbackMs);
  };

  arm();

  return () => {
    state.isStopped = true;

    state.stop();
  };
}
