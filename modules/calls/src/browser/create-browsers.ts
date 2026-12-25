import type { Clock } from '@heynixie/kernel';
import type { CallEnd } from '../types.ts';

// The browser's end of a call, as the web server's connection has it.
export interface BrowserSocket {
  // False once the connection has ended, and then nothing was sent.
  readonly send: (data: string | Uint8Array) => boolean;
  readonly readWaitingBytes: () => number;
  readonly close: () => void;
}

export interface BrowserHandlers {
  readonly receive: (data: string | Uint8Array) => void;
  readonly closed: () => void;
}

// One connection of the browser that carries a call.
export interface JoinedBrowser {
  readonly socket: BrowserSocket;

  // Aborts once the connection is over, or a newer one took its place.
  readonly over: AbortSignal;

  // Takes what the browser sends from now on. What it sent before is lost.
  readonly listen: (receive: BrowserHandlers['receive']) => void;
}

interface WaitOptions {
  readonly limitMs: number;
  readonly signal: AbortSignal;
}

export interface Browsers {
  // The newest connection of a call takes the place of an older one, which may be dead already.
  readonly join: (callID: string, socket: BrowserSocket) => BrowserHandlers;

  // The connection of the call, once there is one, or null when none came in time.
  readonly waitFor: (callID: string, options: WaitOptions) => Promise<JoinedBrowser | null>;

  // Tells the connection of a call that is over who ended it, and closes it.
  readonly end: (callID: string, endedBy: CallEnd) => void;
}

interface Connection extends JoinedBrowser {
  readonly end: () => void;
}

// Which connection carries the sound of each call. It is in memory alone, because after a restart
// each browser connects again.
export function createBrowsers(clock: Pick<Clock, 'sleep'>): Browsers {
  const connections = new Map<string, Connection>();
  const waiting = new Map<string, Set<() => void>>();

  const leave = (callID: string): void => {
    const connection = connections.get(callID);

    connections.delete(callID);
    connection?.end();
    connection?.socket.close();
  };

  return {
    join: (callID, socket) => {
      leave(callID);

      const over = new AbortController();

      const heard: { receive: BrowserHandlers['receive'] } = { receive: () => {} };

      const connection: Connection = {
        socket,
        over: over.signal,
        listen: (receive) => {
          heard.receive = receive;
        },
        end: () => {
          over.abort();
        },
      };

      connections.set(callID, connection);

      for (const wake of waiting.get(callID) ?? []) {
        wake();
      }

      return {
        receive: (data) => {
          if (!over.signal.aborted) {
            heard.receive(data);
          }
        },
        closed: () => {
          over.abort();

          if (connections.get(callID) === connection) {
            connections.delete(callID);
          }
        },
      };
    },
    waitFor: async (callID, options) => {
      const present = connections.get(callID);

      if (present !== undefined) {
        return present;
      }

      const joined = new AbortController();

      const wakes = waiting.get(callID) ?? new Set();

      const wake = (): void => {
        joined.abort();
      };

      wakes.add(wake);
      waiting.set(callID, wakes);

      await clock.sleep(options.limitMs, AbortSignal.any([joined.signal, options.signal]));

      wakes.delete(wake);

      if (wakes.size === 0) {
        waiting.delete(callID);
      }

      return connections.get(callID) ?? null;
    },
    end: (callID, endedBy) => {
      connections.get(callID)?.socket.send(`ended:${endedBy}`);
      leave(callID);
    },
  };
}
