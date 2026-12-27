import { runWithinLimit } from '../act/run-within-limit.ts';
import type { BrowserLock } from '../lock/types.ts';
import { pickRetryDelay } from '../session/pick-retry-delay.ts';
import type { PageView } from '../types.ts';
import type { StartTimer } from '../utils/start-platform-timer.ts';
import { waitForDelay } from './wait-for-delay.ts';

export interface ShownPage {
  readonly feedID: string;

  // null for a page that shows no thread
  readonly threadID: string | null;
}

export interface ShowSenderOptions {
  readonly page: PageView;
  readonly show: (page: ShownPage, signal: AbortSignal) => Promise<unknown>;
  readonly startTimer: StartTimer;

  // nobody sees a page under the cover
  readonly lock: Pick<BrowserLock, 'readState' | 'subscribe'>;
}

export interface ShowSender {
  // Takes the feed that the page holds on screen, or null once it has none.
  readonly updateFeed: (feedID: string | null) => void;

  // Names the thread that the page shows, until the returned function runs. The newest one counts.
  readonly addThread: (threadID: string) => () => void;

  // Watches visibility and the lock until the returned function runs.
  readonly start: () => () => void;
}

// nixie counts a page for 90 seconds after each call
const showEveryMs = 60_000;
const answerLimitMs = 10_000;

interface SenderState {
  isShown: boolean;
  isReporting: boolean;
  feedID: string | null;

  // A cover or a different feed ends even a report in flight.
  sending: AbortController | null;

  // Hiding the tab or changing threads ends the wait between reports.
  waiting: AbortController;
}

// Tells nixie that the page is on screen: at once with each new feed and thread, and every minute. Each
// call waits for the one before it, so an old thread never arrives after a new one.
export function createShowSender(options: ShowSenderOptions): ShowSender {
  const state: SenderState = {
    isShown: false,
    isReporting: false,
    feedID: null,
    sending: null,
    waiting: new AbortController(),
  };

  const threads = new Set<{ readonly threadID: string }>();

  const sendShown = async (feedID: string, signal: AbortSignal): Promise<boolean> => {
    const threadID = [...threads].at(-1)?.threadID ?? null;

    try {
      await runWithinLimit(
        options,
        { operation: 'live.show', limitMs: answerLimitMs },
        (limitSignal) => options.show({ feedID, threadID }, AbortSignal.any([signal, limitSignal])),
      );

      return true;
    } catch {
      // The feed itself hears of a lock, an ended session or a lost connection, and acts on it.
      return false;
    }
  };

  const runSending = async (feedID: string, signal: AbortSignal): Promise<void> => {
    let failures = 0;

    while (!signal.aborted) {
      state.waiting = new AbortController();

      const waitSignal = state.waiting.signal;

      state.isReporting = true;

      const isSent = await sendShown(feedID, signal);

      if (signal.aborted) {
        return;
      }

      state.isReporting = false;

      if (!state.isShown) {
        state.sending = null;

        return;
      }

      const delayMs = isSent ? showEveryMs : pickRetryDelay(failures);

      failures = isSent ? 0 : failures + 1;

      await waitForDelay(delayMs, options.startTimer, AbortSignal.any([signal, waitSignal]));
    }
  };

  const stopSending = (): void => {
    state.isReporting = false;
    state.sending?.abort();
    state.sending = null;
  };

  const look = (): void => {
    const isCovered = options.lock.readState().kind !== 'open';

    // An intermediary may deliver an aborted report after the next report on this same feed.
    if (!state.isShown && state.isReporting && !isCovered) {
      state.waiting.abort();
    } else if (state.feedID === null || isCovered || !state.isShown) {
      stopSending();
    } else if (state.sending === null) {
      const controller = new AbortController();

      state.sending = controller;
      void runSending(state.feedID, controller.signal);
    }
  };

  const updateFeed = (feedID: string | null): void => {
    if (feedID === state.feedID) {
      return;
    }

    stopSending();

    state.feedID = feedID;

    look();
  };

  return {
    updateFeed,
    addThread: (threadID) => {
      const shown = { threadID };

      threads.add(shown);
      state.waiting.abort();

      return () => {
        threads.delete(shown);
        state.waiting.abort();
      };
    },
    start: () => {
      state.isShown = options.page.isShown();

      const stopLock = options.lock.subscribe(look);

      const stopPage = options.page.subscribe((isShown) => {
        state.isShown = isShown;

        look();
      });

      return () => {
        stopPage();
        stopLock();
      };
    },
  };
}
