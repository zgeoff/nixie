import type { SessionRow } from '../types.ts';

// How a wait closed: its session ended or was locked, its caller gave up, or nixie stopped.
type WaitClose = 'ended' | 'locked' | 'aborted' | 'stopped';

export interface SessionWait {
  // Resolves at the next close, or once the session has another time to lock itself at. Each call
  // takes the place of the last one.
  readonly waitForChange: () => Promise<undefined>;
  readonly readClose: () => WaitClose | null;

  // Keeps how the session was last read, so a lock that falls with the time shows at once.
  readonly keep: (session: SessionRow) => void;

  // Ends the wait, whatever came of it.
  readonly leave: () => void;
}

type WaitUntil = 'ended' | 'locked';

export interface SessionWaits {
  readonly start: (sessionID: string, until: WaitUntil, signal: AbortSignal) => SessionWait;
  readonly end: (sessionID: string) => void;

  // Closes each wait that a lock ends.
  readonly lock: (sessionID: string) => void;
  readonly change: (sessionID: string) => void;

  // How a session that something waits on until its lock has closed, or null while it is open.
  readonly findClose: (
    sessionID: string,
    isLocked: (session: SessionRow) => boolean,
  ) => 'ended' | 'locked' | null;

  // Closes every wait still open.
  readonly stop: () => void;
}

interface Waiting {
  readonly sessionID: string;
  readonly until: WaitUntil;
  close: WaitClose | null;
  session: SessionRow | null;
  changed: PromiseWithResolvers<undefined>;
}

// Who waits for the end or the lock of each session. It lives in memory, since a restart ends every wait.
export function createSessionWaits(): SessionWaits {
  const waiting = new Set<Waiting>();

  const closeEntry = (entry: Waiting, close: WaitClose): void => {
    entry.close ??= close;

    entry.changed.resolve(undefined);
  };

  // So a wait that takes over from one that leaves knows at once when the session locks itself.
  const findKept = (sessionID: string): SessionRow | null => {
    for (const entry of waiting) {
      const isOpen = entry.until === 'locked' && entry.close === null;

      if (entry.sessionID === sessionID && isOpen && entry.session !== null) {
        return entry.session;
      }
    }

    return null;
  };

  return {
    start: (sessionID, until, signal) => {
      const entry: Waiting = {
        sessionID,
        until,
        close: null,
        session: findKept(sessionID),
        changed: Promise.withResolvers<undefined>(),
      };

      const onAbort = () => {
        closeEntry(entry, 'aborted');
      };

      waiting.add(entry);

      if (signal.aborted) {
        onAbort();
      }

      signal.addEventListener('abort', onAbort, { once: true });

      return {
        waitForChange: () => {
          // A new one each time, because a promise keeps everything that ever waited on it.
          entry.changed = Promise.withResolvers<undefined>();

          return entry.changed.promise;
        },
        readClose: () => entry.close,
        keep: (session) => {
          entry.session = session;
        },
        leave: () => {
          waiting.delete(entry);
          signal.removeEventListener('abort', onAbort);
        },
      };
    },
    end: (sessionID) => {
      for (const entry of waiting) {
        if (entry.sessionID === sessionID) {
          closeEntry(entry, 'ended');
        }
      }
    },
    lock: (sessionID) => {
      for (const entry of waiting) {
        if (entry.sessionID === sessionID && entry.until === 'locked') {
          closeEntry(entry, 'locked');
        }
      }
    },
    change: (sessionID) => {
      for (const entry of waiting) {
        if (entry.sessionID === sessionID) {
          entry.session = null;

          entry.changed.resolve(undefined);
        }
      }
    },
    findClose: (sessionID, isLocked) => {
      for (const entry of waiting) {
        if (entry.sessionID === sessionID && entry.until === 'locked') {
          if (entry.close === 'ended' || entry.close === 'locked') {
            return entry.close;
          }

          if (entry.session !== null && isLocked(entry.session)) {
            return 'locked';
          }
        }
      }

      return null;
    },
    stop: () => {
      for (const entry of waiting) {
        closeEntry(entry, 'stopped');
      }
    },
  };
}
