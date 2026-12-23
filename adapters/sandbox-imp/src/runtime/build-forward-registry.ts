import type { AnswerGuest, HostForward } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import { startToolRelay } from '../routing/start-tool-relay.ts';
import type { ImpForward, ImpPort } from '../types.ts';

// What an imp reaches of this host.
export interface GuestWays {
  // Runs behind the guest's tool port, on a server of this host's loopback.
  readonly answer: AnswerGuest | null;
  readonly forwards: readonly HostForward[];
}

export interface ForwardRegistry {
  // Opens the imp's ways to this host. An imp that already answers keeps its answer, and one with
  // forwards gets the ones given now, because each can lead to another port than the last time.
  readonly listen: (name: string, ways: GuestWays) => Promise<void>;

  // Opens each forward again that impd has ended, as it does when it sleeps an idle imp, and leaves
  // an imp with none alone.
  readonly reopen: (name: string) => Promise<void>;

  // Stops the forwards and the server; an imp with none is no error.
  readonly hush: (name: string) => Promise<void>;
}

// impd may take long to listen, or never do, so a stop reaches the forward without that wait.
interface OpenedForward {
  readonly forward: ImpForward;
  readonly listening: Promise<void>;
}

// One port of an imp's guest, whose reverse forward impd ends at each sleep.
interface HeldForward extends HostForward {
  opened: OpenedForward | null;
}

// The server that runs an imp's answer outlives an idle sleep.
interface HeldWays {
  readonly server: Bun.Server<undefined> | null;
  readonly forwards: readonly HeldForward[];
}

export function buildForwardRegistry(port: ImpPort): ForwardRegistry {
  const held = new Map<string, HeldWays>();

  const openForward = (name: string, entry: HeldForward): Promise<void> => {
    const target = { host: '127.0.0.1', port: entry.hostPort };

    const forward = port.openReverseForward(name, entry.guestPort, (accept) => {
      startToolRelay(target, accept);
    });

    const opened = { forward, listening: waitUntilListening(forward) };

    entry.opened = opened;
    void forgetWhenEnded(entry, opened);

    return opened.listening;
  };

  const openAll = async (name: string, ways: HeldWays): Promise<void> => {
    await Promise.all(
      ways.forwards.map((entry) => entry.opened?.listening ?? openForward(name, entry)),
    );
  };

  const hush = async (name: string): Promise<void> => {
    const ways = held.get(name);

    held.delete(name);

    for (const entry of ways?.forwards ?? []) {
      entry.opened?.forward.stop();
    }

    await ways?.server?.stop(true);
  };

  return {
    listen: async (name, ways) => {
      const known = held.get(name);

      if (known !== undefined && ways.forwards.length === 0) {
        await openAll(name, known);

        return;
      }

      await hush(name);

      if (ways.answer === null && ways.forwards.length === 0) {
        return;
      }

      const opened = openWays(ways);

      held.set(name, opened);

      await openAll(name, opened);
    },
    reopen: async (name) => {
      const ways = held.get(name);

      if (ways !== undefined) {
        await openAll(name, ways);
      }
    },
    hush,
  };
}

async function waitUntilListening(forward: ImpForward): Promise<void> {
  try {
    await forward.listening;
  } catch (error) {
    forward.stop();
    throw error;
  }
}

async function forgetWhenEnded(entry: HeldForward, opened: OpenedForward): Promise<void> {
  try {
    await opened.listening;
    await opened.forward.ended;
  } catch {}

  if (entry.opened === opened) {
    entry.opened = null;
  }
}

function openWays(ways: GuestWays): HeldWays {
  const server = ways.answer === null ? null : serveAnswer(ways.answer);

  const answering =
    server === null ? [] : [{ guestPort: GUEST_TOOL_PORT, hostPort: server.port ?? 0 }];

  return {
    server,
    forwards: [...answering, ...ways.forwards].map((forward) => ({
      guestPort: forward.guestPort,
      hostPort: forward.hostPort,
      opened: null,
    })),
  };
}

function serveAnswer(answer: AnswerGuest): Bun.Server<undefined> {
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answer,

    // Never Bun's own error page and print, which hold file paths, source and the request.
    development: false,
    error: () => new Response(null, { status: 500 }),
  });
}
