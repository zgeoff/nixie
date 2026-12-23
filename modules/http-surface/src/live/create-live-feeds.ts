import type { WireLiveEvent, WirePreview } from '@heynixie/contract';
import type { Clock, IDSource } from '@heynixie/kernel';
import { z } from 'zod';
import type { LiveFeeds } from '../types.ts';
import { hubKey } from './hub-key.ts';
import type { FeedEnd, FeedOwner } from './hub-key.ts';

export interface LiveFeedsOptions {
  readonly clock: Clock;

  // Names each feed.
  readonly ids: Pick<IDSource, 'uuid'>;

  // Prints what went wrong with a preview. A line never holds what the preview says.
  readonly printFailure: (line: string) => void;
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
  readonly owner: FeedOwner;
  readonly queue: WireLiveEvent[];
  shown: Shown | null;
  end: FeedEnd | null;
  wake: () => void;
}

// Every open feed, and what each page shows. Nothing is kept for a feed that is not open: the
// durable record is the event log, which a feed follows on its own. A distribution makes this before
// its features, so a feature can send to pages that open later.
export function createLiveFeeds(options: LiveFeedsOptions): LiveFeeds {
  const clock = options.clock;

  const entries = new Set<Entry>();
  const watching = new Set<() => void>();

  const state: { lastShownAtMs: number | null; isStopped: boolean } = {
    lastShownAtMs: null,
    isStopped: false,
  };

  const tellWatching = () => {
    for (const onChange of watching) {
      try {
        onChange();
      } catch (error) {
        options.printFailure(`a watcher of the open pages failed: ${String(error)}`);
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
    readLastShownAtMs: () => state.lastShownAtMs,
    previewsFor: (name) => (sent) => {
      const preview = featurePreview.parse({ ...sent, kind: 'feature', name });

      const bytes = new TextEncoder().encode(JSON.stringify(preview)).length;

      if (bytes > MAX_FEATURE_PREVIEW_BYTES) {
        options.printFailure(
          `a preview of ${name} was dropped: it holds ${String(bytes)} bytes, past the ${String(MAX_FEATURE_PREVIEW_BYTES)} it may`,
        );

        return;
      }

      sendPreview(preview);
    },
    writeTurnPreview: sendPreview,
    [hubKey]: {
      show: (request) => {
        const entry = [...entries].find((open) => open.feedID === request.feedID);

        if (
          entry === undefined ||
          entry.owner.sessionID !== request.sessionID ||
          entry.end !== null
        ) {
          return false;
        }

        const nowMs = clock.now();
        const before = entry.shown;

        const shown: Shown = {
          threadID: request.threadID,
          untilMs: nowMs + SHOWN_FOR_MS,
          lapse: new AbortController(),
        };

        state.lastShownAtMs = nowMs;
        entry.shown = shown;
        before?.lapse.abort();
        void waitForLapse(entry, shown);

        if ((before?.threadID ?? null) !== shown.threadID) {
          tellWatching();
        }

        return true;
      },
      collectOwners: () => {
        const bySession = new Map<string, FeedOwner>();

        for (const entry of entries) {
          bySession.set(entry.owner.sessionID, entry.owner);
        }

        return [...bySession.values()];
      },
      endSession: (sessionID) => {
        for (const entry of entries) {
          if (entry.owner.sessionID === sessionID) {
            endEntry(entry, 'signed-out');
          }
        }
      },
      stop: () => {
        state.isStopped = true;

        for (const entry of entries) {
          endEntry(entry, 'stopped');
        }
      },
      subscribe: (wantsPreviews, owner) => {
        const entry: Entry = {
          feedID: options.ids.uuid(),
          wantsPreviews,
          owner,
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
          readEnd: () => entry.end,
        };
      },
    },
  };
}
