// Why a connection ended: gone when the client or the network went, and finished when the feature
// closed it.
export type ConnectionEnd =
  | 'gone'
  | 'finished'
  | 'refused'
  | 'session-ended'
  | 'locked'
  | 'too-slow'
  | 'too-big'
  | 'failed'
  | 'stopped';

// One connection, from the request for it until it ends.
export interface ConnectionLife {
  // Aborts at the end.
  readonly signal: AbortSignal;
  readonly readEnd: () => ConnectionEnd | null;

  // The first end stands, and any later one does nothing.
  readonly end: (end: ConnectionEnd) => void;
}

export interface ConnectionLives {
  readonly start: () => ConnectionLife;

  // Ends every connection, and each one started later.
  readonly stop: () => void;
}

// Every connection of the web server that has not ended.
export function createConnectionLives(): ConnectionLives {
  const lives = new Set<ConnectionLife>();

  const state = { isStopped: false };

  return {
    start: () => {
      const ended = new AbortController();

      const held: { end: ConnectionEnd | null } = { end: null };

      const life: ConnectionLife = {
        signal: ended.signal,
        readEnd: () => held.end,
        end: (end) => {
          if (held.end !== null) {
            return;
          }

          held.end = end;

          lives.delete(life);
          ended.abort();
        },
      };

      lives.add(life);

      if (state.isStopped) {
        life.end('stopped');
      }

      return life;
    },
    stop: () => {
      state.isStopped = true;

      for (const life of lives) {
        life.end('stopped');
      }
    },
  };
}
