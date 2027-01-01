import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import type { InboxID, LiveEvent, OperationName, PageView, WireEvent } from '../types.ts';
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
  readonly isReading?: (event: WireEvent | null) => boolean;

  // Reads again after the event, or for null after changes that no event told of, and answers once the
  // read ends whether the page now shows what nixie holds. It starts no further request once the signal
  // aborts.
  readonly read: (event: WireEvent | null, signal: AbortSignal) => Promise<boolean>;

  // Drops erased words immediately. The read follows the burst, as it does for a reader
  // that batches erases but leaves the drop to the operation's watcher.
  readonly dropErased?: (event: WireEvent) => void;

  // The page may have missed an erase while the stream was away.
  readonly dropOld?: () => void;
}

// Reads that may still show old data. A suspended page waits for all reads until the next round.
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
  readonly showThread: (threadID: InboxID) => () => void;

  // Unlike availability, the connection drops immediately between streams. Previews have no fallback.
  readonly isConnected: () => boolean;
  readonly subscribeToConnection: (onChange: () => void) => () => void;
  readonly isAvailable: () => boolean;
  readonly subscribeToAvailability: (onChange: () => void) => () => void;
  readonly collectLateOperations: () => LateOperations;
  readonly subscribeToLateOperations: (onChange: (isGuarding: boolean) => void) => () => void;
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
  isConnected: boolean;
  isAvailable: boolean;
  stopFallback: (() => void) | null;
  stopSender: () => void;

  // whether the page suspended and has not begun to read again since
  isBehind: boolean;

  // aborts as the page suspends
  reading: AbortController;
}

// The one stream of a tab, open while any page retains it and the browser can run it. A first open or a
// reconnect reads every watched read again, because a change committed while the stream was away
// reached no listener.
export function createLiveFeed(options: LiveFeedOptions): LiveFeed {
  const state: FeedState = {
    retained: 0,
    controller: null,
    isConnected: false,
    isAvailable: true,
    stopFallback: null,
    stopSender: () => {},
    isBehind: false,
    reading: new AbortController(),
  };

  const sender = createShowSender(options);

  const listeners = new Set<(event: LiveEvent) => void>();
  const readers = new Set(options.readers);
  const connectionListeners = new Set<() => void>();
  const availabilityListeners = new Set<() => void>();
  const lateListeners = new Set<(isGuarding: boolean) => void>();

  // A change may arrive just before the tab goes into the background. Keep its read running
  // and guard the affected buttons until the latest read finishes. A queued burst has no try yet.
  const pendingReaders = new Map<LiveReader, AbortController | null>();
  const lateReaders = new Set<LiveReader>();

  const notifyLate = (isGuarding = false): void => {
    for (const listener of lateListeners) {
      listener(isGuarding);
    }
  };

  // Only the latest read of a late reader counts, because it may replace one that then ends early. One
  // that fails tries again, because the page still shows an old state.
  const runRead = async (
    reader: LiveReader,
    event: WireEvent | null,
    isLate: boolean,
  ): Promise<void> => {
    const controller = new AbortController();

    const signal = AbortSignal.any([controller.signal, state.reading.signal]);

    if (isLate) {
      pendingReaders.get(reader)?.abort();
      lateReaders.add(reader);
    }

    pendingReaders.set(reader, controller);

    let isCurrent = await reader.read(event, signal);

    if (pendingReaders.get(reader) !== controller) {
      return;
    }

    if (!lateReaders.has(reader)) {
      pendingReaders.delete(reader);

      return;
    }

    for (let failures = 0; !isCurrent && !signal.aborted; failures += 1) {
      await waitForDelay(pickRetryDelay(failures), options.startTimer, signal);

      if (!signal.aborted && !options.page.isShown()) {
        await waitForReturn(options.page, signal);
      }

      if (!signal.aborted) {
        isCurrent = await reader.read(event, signal);
      }
    }

    if (!signal.aborted) {
      pendingReaders.delete(reader);
      lateReaders.delete(reader);

      notifyLate();
    }
  };

  const gatherer = createBurstGatherer<LiveReader, WireEvent | null>({
    startTimer: options.startTimer,
    read: (reader, event) => {
      if (reader.isReading?.(event) === true) {
        gatherer.add(reader, event);
      } else {
        void runRead(reader, event, lateReaders.has(reader));
      }
    },
  });

  const handleEvent = (reader: LiveReader, event: WireEvent): void => {
    const isErase = event.eventKind === ERASED_EVENT_KIND;
    const isLate = lateReaders.has(reader);
    const needsGuard = isLate || !options.page.isShown();

    const shouldBatch =
      (isErase && reader.dropErased !== undefined) || reader.shouldBatch?.(event) === true;

    if (!shouldBatch) {
      gatherer.remove(reader);
      void runRead(reader, event, needsGuard);

      return;
    }

    if (isErase) {
      reader.dropErased?.(event);
    }

    if (isErase || needsGuard) {
      pendingReaders.get(reader)?.abort();
      lateReaders.add(reader);
    }

    pendingReaders.set(reader, null);

    // A change while catching up still needs the full read, including earlier pages.
    const pending = isLate && !isErase ? null : event;

    gatherer.add(reader, pending);
  };

  const startRound = (): void => {
    gatherer.stop();

    const wasBehind = state.isBehind;

    state.isBehind = false;

    for (const reader of readers) {
      reader.dropOld?.();
      void runRead(reader, null, wasBehind || lateReaders.has(reader));
    }

    if (wasBehind) {
      notifyLate();
    }
  };

  const stopReads = (): void => {
    gatherer.stop();
    state.reading.abort();

    state.reading = new AbortController();

    pendingReaders.clear();
    lateReaders.clear();
  };

  const setConnected = (connected: boolean): void => {
    if (state.isConnected === connected) {
      return;
    }

    state.isConnected = connected;

    for (const listener of connectionListeners) {
      listener();
    }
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

    const stopVisibility = options.page.subscribe((isShown) => {
      if (!isShown && pendingReaders.size > 0) {
        for (const reader of pendingReaders.keys()) {
          lateReaders.add(reader);
        }

        notifyLate(true);
      }
    });

    controller.signal.addEventListener('abort', stopVisibility, { once: true });

    void runLiveConnection({
      follow: options.follow,
      signal: controller.signal,
      startTimer: options.startTimer,
      page: options.page,
      onSuspended: () => {
        setConnected(false);

        sender.updateFeed(null);

        stopReads();

        state.isBehind = true;

        // The fallback reads stop when the page suspends. The next failed attempt after its return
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
        if (state.controller === controller) {
          setConnected(false);

          sender.updateFeed(null);
        }
      },
      onEvent: (event) => {
        if (event.kind === 'event' && !isRoutineEvent(event.event)) {
          for (const reader of readers) {
            if (reader.shouldRead(event.event)) {
              handleEvent(reader, event.event);
            }
          }

          if (
            lateReaders.size > 0 &&
            (event.event.eventKind === ERASED_EVENT_KIND || !options.page.isShown())
          ) {
            notifyLate(true);
          }
        }

        for (const listener of listeners) {
          listener(event);
        }

        if (event.kind === 'opened' && state.controller === controller) {
          setConnected(true);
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

    setConnected(false);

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
        pendingReaders.get(reader)?.abort();
        pendingReaders.delete(reader);

        if (lateReaders.delete(reader)) {
          notifyLate();
        }
      };
    },
    showThread: sender.addThread,
    isConnected: () => state.isConnected,
    subscribeToConnection: (onChange) => {
      connectionListeners.add(onChange);

      return () => {
        connectionListeners.delete(onChange);
      };
    },
    isAvailable: () => state.isAvailable,
    subscribeToAvailability: (onChange) => {
      availabilityListeners.add(onChange);

      return () => {
        availabilityListeners.delete(onChange);
      };
    },
    collectLateOperations: () =>
      state.isBehind ? 'all' : [...lateReaders].map((reader) => reader.operation),
    subscribeToLateOperations: (onChange) => {
      lateListeners.add(onChange);

      return () => {
        lateListeners.delete(onChange);
      };
    },
  };
}

function waitForReturn(page: PageView, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      stop();

      signal.removeEventListener('abort', finish);

      resolve();
    };

    const stop = page.subscribe((isShown) => {
      if (isShown) {
        finish();
      }
    });

    signal.addEventListener('abort', finish, { once: true });
  });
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
