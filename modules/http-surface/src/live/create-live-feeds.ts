import type { WireLiveEvent, WirePreview } from '@heynixie/contract';
import type { Clock, IDSource, Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { z } from 'zod';
import { waitForEnd } from '../sessions/wait-for-end.ts';
import type { FeedEnd, LiveFeeds } from '../types.ts';
import { hubKey } from './hub-key.ts';
import type { ShowPorts } from './hub-key.ts';

export interface LiveFeedsOptions {
  readonly clock: Clock;

  // Names each feed.
  readonly ids: Pick<IDSource, 'uuid'>;

  readonly log: Log;
}

// How long one live.show counts. A page on screen sends one every 60 seconds.
const SHOWN_FOR_MS = 90_000;

// A preview is a hint, so a feature that sends a page of text is at fault.
const MAX_FEATURE_PREVIEW_BYTES = 4096;

const featurePreview = z.object({
  kind: z.literal('feature'),
  name: z.string(),
  threadID: z.string(),
  value: z.json(),
});

interface Shown {
  readonly threadID: string | null;
  readonly untilMs: number;

  // Ends the wait for untilMs.
  readonly lapse: AbortController;
}

interface Entry {
  readonly feedID: string;
  readonly wantsPreviews: boolean;
  readonly sessionID: string;
  readonly queue: WireLiveEvent[];
  shown: Shown | null;
  end: FeedEnd | null;
  wake: () => void;
}

// When a page of one session last said that it was on screen.
interface LastShown {
  readonly atMs: number;

  // Answers at once, where the wait below hears of a lock a moment later.
  readonly isLocked: () => boolean;

  // Ends the wait for the session's lock.
  readonly wait: AbortController;
}

// Every open feed, and what each page shows. Of a feed that closed, only the time its session last
// showed nixie stays, until a lock: the durable record is the event log, which a feed follows on its
// own. A distribution makes this before its features, so a feature can send to pages that open later.
export function createLiveFeeds(options: LiveFeedsOptions): LiveFeeds {
  const clock = options.clock;

  const entries = new Set<Entry>();
  const watching = new Set<() => void>();

  const state = { isStopped: false };

  const lastShown = new Map<string, LastShown>();

  const tellWatching = () => {
    for (const onChange of watching) {
      try {
        onChange();
      } catch (error) {
        options.log('web.watcher_failed', { ...toErrorFields(error) }, 'warn');
      }
    }
  };

  const sendPreview = (preview: WirePreview) => {
    for (const entry of entries) {
      if (entry.wantsPreviews) {
        entry.queue.push({ kind: 'preview', preview });
        entry.wake();
      }
    }
  };

  const endEntry = (entry: Entry, end: FeedEnd) => {
    entry.end ??= end;

    entry.wake();
  };

  const clearShown = (entry: Entry) => {
    const shown = entry.shown;

    if (shown === null) {
      return;
    }

    entry.shown = null;

    shown.lapse.abort();

    if (shown.threadID !== null) {
      tellWatching();
    }
  };

  // A locked browser shows its cover, so nobody looks at what its pages showed.
  const clearSession = (sessionID: string) => {
    lastShown.get(sessionID)?.wait.abort();
    lastShown.delete(sessionID);

    for (const entry of entries) {
      if (entry.sessionID === sessionID) {
        clearShown(entry);
      }
    }
  };

  // Waits for the lock apart from any feed, because a page closes its feed when it is hidden.
  const recordShown = (sessionID: string, atMs: number, ports: ShowPorts) => {
    const before = lastShown.get(sessionID);

    if (before !== undefined) {
      lastShown.set(sessionID, { ...before, atMs });

      return;
    }

    const wait = new AbortController();

    lastShown.set(sessionID, {
      atMs,
      isLocked: () => ports.signedIn.findClose(sessionID) === 'locked',
      wait,
    });

    const onEnd = (end: FeedEnd) => {
      if (end === 'locked') {
        clearSession(sessionID);
      }
    };

    void waitForEnd(ports, { sessionID, until: 'locked', onEnd }, wait.signal);
  };

  // Tells the watchers once a page has gone quiet, since nothing else would.
  const waitForLapse = async (entry: Entry, shown: Shown) => {
    await clock.sleep(SHOWN_FOR_MS, shown.lapse.signal);

    if (entry.shown === shown) {
      clearShown(entry);
    }
  };

  return {
    watchers: {
      read: (threadID) =>
        [...entries].filter(
          (entry) => entry.shown?.threadID === threadID && clock.now() < entry.shown.untilMs,
        ).length,
      subscribe: (onChange) => {
        // Its own function, so a caller that subscribes the same one twice ends each apart.
        const listener = () => {
          onChange();
        };

        watching.add(listener);

        return () => {
          watching.delete(listener);
        };
      },
    },
    readLastShownAtMs: () => {
      const times = [...lastShown.values()]
        .filter((shown) => !shown.isLocked())
        .map((shown) => shown.atMs);

      return times.length === 0 ? null : Math.max(...times);
    },
    previewsFor: (name) => (sent) => {
      const preview = featurePreview.parse({ ...sent, kind: 'feature', name });

      const bytes = new TextEncoder().encode(JSON.stringify(preview)).length;

      if (bytes > MAX_FEATURE_PREVIEW_BYTES) {
        options.log(
          'web.preview_dropped',
          { preview: name, bytes, mostBytes: MAX_FEATURE_PREVIEW_BYTES },
          'warn',
        );

        return;
      }

      sendPreview(preview);
    },
    writeTurnPreview: sendPreview,
    [hubKey]: {
      show: (request, ports) => {
        const entry = [...entries].find((open) => open.feedID === request.feedID);

        if (entry === undefined || entry.sessionID !== request.sessionID || entry.end !== null) {
          return false;
        }

        const nowMs = clock.now();
        const before = entry.shown;

        const shown: Shown = {
          threadID: request.threadID,
          untilMs: nowMs + SHOWN_FOR_MS,
          lapse: new AbortController(),
        };

        recordShown(entry.sessionID, nowMs, ports);

        entry.shown = shown;
        before?.lapse.abort();
        void waitForLapse(entry, shown);

        if ((before?.threadID ?? null) !== shown.threadID) {
          tellWatching();
        }

        return true;
      },
      stop: () => {
        state.isStopped = true;

        for (const entry of entries) {
          endEntry(entry, 'stopped');
        }

        for (const shown of lastShown.values()) {
          shown.wait.abort();
        }
      },
      subscribe: (wantsPreviews, sessionID) => {
        const entry: Entry = {
          feedID: options.ids.uuid(),
          wantsPreviews,
          sessionID,
          queue: [],
          shown: null,
          end: state.isStopped ? 'stopped' : null,
          wake: () => {},
        };

        entries.add(entry);

        return {
          feedID: entry.feedID,
          take: () => entry.queue.splice(0),
          wait: (signal) =>
            entry.queue.length > 0 || entry.end !== null || signal.aborted
              ? Promise.resolve()
              : new Promise<void>((resolve) => {
                  const end = () => {
                    entry.wake = () => {};

                    signal.removeEventListener('abort', end);

                    resolve();
                  };

                  entry.wake = end;

                  signal.addEventListener('abort', end, { once: true });
                }),
          leave: () => {
            entries.delete(entry);

            clearShown(entry);
          },
          end: (end) => {
            endEntry(entry, end);

            if (end === 'locked') {
              clearSession(sessionID);
            }
          },
          readEnd: () => entry.end,
        };
      },
    },
  };
}
