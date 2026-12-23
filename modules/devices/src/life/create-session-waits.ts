// How a wait closed: its session ended, its caller gave up, or nixie stopped.
type WaitClose = 'ended' | 'aborted' | 'stopped';

interface SessionWait {
  readonly closed: Promise<WaitClose>;

  // Ends the wait, whatever came of it.
  readonly leave: () => void;
}

export interface SessionWaits {
  readonly start: (sessionID: string, signal: AbortSignal) => SessionWait;
  readonly end: (sessionID: string) => void;

  // Closes every wait still open.
  readonly stop: () => void;
}

interface Waiting {
  readonly sessionID: string;
  readonly closed: PromiseWithResolvers<WaitClose>;
}

// Who waits for the end of each session. It lives in memory, since a restart ends every wait.
export function createSessionWaits(): SessionWaits {
  const waiting = new Set<Waiting>();

  return {
    start: (sessionID, signal) => {
      const entry: Waiting = { sessionID, closed: Promise.withResolvers<WaitClose>() };

      const onAbort = () => {
        entry.closed.resolve('aborted');
      };

      waiting.add(entry);

      if (signal.aborted) {
        onAbort();
      }

      signal.addEventListener('abort', onAbort, { once: true });

      return {
        closed: entry.closed.promise,
        leave: () => {
          waiting.delete(entry);
          signal.removeEventListener('abort', onAbort);
        },
      };
    },
    end: (sessionID) => {
      for (const entry of waiting) {
        if (entry.sessionID === sessionID) {
          entry.closed.resolve('ended');
        }
      }
    },
    stop: () => {
      for (const entry of waiting) {
        entry.closed.resolve('stopped');
      }
    },
  };
}
