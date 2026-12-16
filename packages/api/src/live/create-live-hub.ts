import type { LiveEvent, LiveSubscription } from './types.ts';

export interface LiveHub {
  // Every open stream gets the event, in the order it was sent.
  readonly send: (event: LiveEvent) => void;

  // Makes every open stream read again now, such as after a write it will find in the log.
  readonly wake: () => void;

  // A stream that asked for no deltas is never queued or woken for one.
  readonly subscribe: (wantsDeltas: boolean, sessionID: string) => LiveSubscription;

  // Ends every open stream of the session, and wakes it so it ends now.
  readonly endSession: (sessionID: string) => void;
}

interface Entry {
  readonly wantsDeltas: boolean;
  readonly sessionID: string;
  readonly queue: LiveEvent[];
  ended: boolean;
  wake: () => void;
}

// Fans one sender out to every open stream. Nothing is kept for a stream that is not open: the
// durable record is the event log, which a stream reads on its own.
export function createLiveHub(): LiveHub {
  const subscriptions = new Set<Entry>();

  return {
    send(event) {
      for (const subscription of subscriptions) {
        if (event.kind !== 'delta' || subscription.wantsDeltas) {
          subscription.queue.push(event);
          subscription.wake();
        }
      }
    },
    wake() {
      for (const subscription of subscriptions) {
        subscription.wake();
      }
    },
    endSession(sessionID) {
      for (const subscription of subscriptions) {
        if (subscription.sessionID === sessionID) {
          subscription.ended = true;

          subscription.wake();
        }
      }
    },
    subscribe(wantsDeltas, sessionID) {
      const entry: Entry = { wantsDeltas, sessionID, queue: [], ended: false, wake: () => {} };

      subscriptions.add(entry);

      return {
        take: () => entry.queue.splice(0),
        wait: (signal, durationMs, clock) =>
          entry.queue.length > 0 || entry.ended
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                const stop = new AbortController();

                const end = () => {
                  entry.wake = () => {};

                  signal.removeEventListener('abort', end);
                  stop.abort();

                  resolve();
                };

                entry.wake = end;

                signal.addEventListener('abort', end, { once: true });

                void (async () => {
                  await clock.sleep(durationMs, stop.signal);

                  end();
                })();
              }),
        leave: () => {
          subscriptions.delete(entry);
        },
        isEnded: () => entry.ended,
      };
    },
  };
}
