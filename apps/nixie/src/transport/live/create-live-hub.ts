import type { WireLiveEvent, WirePreview } from '@heynixie/contract';
import type { Caller } from '../types.ts';

interface LiveSubscription {
  // The previews sent since the last take, in order.
  readonly take: () => WireLiveEvent[];

  // Resolves when a preview waits, when the stream ends, or on abort.
  readonly wait: (signal: AbortSignal) => Promise<void>;
  readonly leave: () => void;
  readonly isEnded: () => boolean;
}

export interface LiveHub {
  // Every open stream that asked for previews gets it, in the order it was sent.
  readonly sendPreview: (preview: WirePreview) => void;
  readonly subscribe: (wantsPreviews: boolean, caller: Caller) => LiveSubscription;

  // The callers of the open streams, one per session, so each can be checked again.
  readonly collectCallers: () => readonly Caller[];

  // Ends every open stream of the session, and wakes it so it ends now.
  readonly endSession: (sessionID: string) => void;
}

interface Entry {
  readonly wantsPreviews: boolean;
  readonly caller: Caller;
  readonly queue: WireLiveEvent[];
  ended: boolean;
  wake: () => void;
}

// Fans one sender out to every open stream. Nothing is kept for a stream that is not open: the
// durable record is the event log, which a stream follows on its own.
export function createLiveHub(): LiveHub {
  const entries = new Set<Entry>();

  return {
    sendPreview(preview) {
      for (const entry of entries) {
        if (entry.wantsPreviews) {
          entry.queue.push({ kind: 'preview', preview });
          entry.wake();
        }
      }
    },
    collectCallers() {
      const bySession = new Map<string, Caller>();

      for (const entry of entries) {
        bySession.set(entry.caller.sessionID, entry.caller);
      }

      return [...bySession.values()];
    },
    endSession(sessionID) {
      for (const entry of entries) {
        if (entry.caller.sessionID === sessionID) {
          entry.ended = true;

          entry.wake();
        }
      }
    },
    subscribe(wantsPreviews, caller) {
      const entry: Entry = {
        wantsPreviews,
        caller,
        queue: [],
        ended: false,
        wake: () => {},
      };

      entries.add(entry);

      return {
        take: () => entry.queue.splice(0),
        wait: (signal) =>
          entry.queue.length > 0 || entry.ended || signal.aborted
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
        },
        isEnded: () => entry.ended,
      };
    },
  };
}
