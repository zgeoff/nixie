// Runs the listener once, when the session ends, unless the returned function runs first. A lock ends
// no session.
export type SubscribeToSessionEnd = (onEnd: () => void) => () => void;

export interface SessionEnd {
  readonly subscribe: SubscribeToSessionEnd;

  // Says which session the browser holds. Another one than before means that the last one ended.
  readonly begin: (sessionID: string) => void;
  readonly end: () => void;
}

// Tells whatever outlives a page, such as a live connection behind a lock, that its session ended.
export function createSessionEnd(): SessionEnd {
  const listeners = new Set<() => void>();

  const held: { sessionID: string | null } = { sessionID: null };

  const end = (): void => {
    const told = [...listeners];

    held.sessionID = null;

    listeners.clear();

    for (const onEnd of told) {
      onEnd();
    }
  };

  return {
    subscribe: (onEnd) => {
      const listener = (): void => {
        onEnd();
      };

      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    begin: (sessionID) => {
      if (held.sessionID !== null && held.sessionID !== sessionID) {
        end();
      }

      held.sessionID = sessionID;
    },
    end,
  };
}
