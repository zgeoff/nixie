import type { AnswerGuest } from '@heynixie/sandbox';
import { startToolRelay } from '../routing/start-tool-relay.ts';
import type { ImpForward, ImpPort } from '../types.ts';

export interface AnswerRegistry {
  // Answers the imp's guest port from a server on this host's loopback, unless it already does.
  readonly listen: (name: string, answer: AnswerGuest) => Promise<void>;

  // Opens the forward again once impd has ended it, as it does when it sleeps an idle imp, and
  // leaves an imp with no answer alone.
  readonly reopen: (name: string) => Promise<void>;

  // Stops the forward and the server; an imp with no answer is no error.
  readonly hush: (name: string) => Promise<void>;
}

// impd may take long to listen, or never do, so a stop reaches the forward without that wait.
interface OpenedForward {
  readonly forward: ImpForward;
  readonly listening: Promise<void>;
}

// One imp's answer: the server that runs it, which outlives an idle sleep, and the reverse forward
// from the guest's port, which impd ends at each sleep.
interface Answering {
  readonly server: Bun.Server<undefined>;
  opened: OpenedForward | null;
}

export function buildAnswerRegistry(port: ImpPort, guestPort: number): AnswerRegistry {
  const answering = new Map<string, Answering>();

  const openForward = (name: string, entry: Answering): Promise<void> => {
    const target = { host: '127.0.0.1', port: entry.server.port ?? 0 };

    const forward = port.openReverseForward(name, guestPort, (accept) => {
      startToolRelay(target, accept);
    });

    const opened = { forward, listening: waitUntilListening(forward) };

    entry.opened = opened;
    void forgetWhenEnded(entry, opened);

    return opened.listening;
  };

  return {
    listen: async (name, answer) => {
      const held = answering.get(name);

      if (held !== undefined) {
        await (held.opened?.listening ?? openForward(name, held));

        return;
      }

      const entry: Answering = {
        server: Bun.serve({
          hostname: '127.0.0.1',
          port: 0,
          idleTimeout: 0,
          fetch: answer,

          // Never Bun's own error page and print, which hold file paths, source and the request.
          development: false,
          error: () => new Response(null, { status: 500 }),
        }),
        opened: null,
      };

      answering.set(name, entry);

      await openForward(name, entry);
    },
    reopen: async (name) => {
      const entry = answering.get(name);

      if (entry !== undefined) {
        await (entry.opened?.listening ?? openForward(name, entry));
      }
    },
    hush: async (name) => {
      const entry = answering.get(name);

      answering.delete(name);

      if (entry === undefined) {
        return;
      }

      entry.opened?.forward.stop();

      await entry.server.stop(true);
    },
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

async function forgetWhenEnded(entry: Answering, opened: OpenedForward): Promise<void> {
  try {
    await opened.listening;
    await opened.forward.ended;
  } catch {}

  if (entry.opened === opened) {
    entry.opened = null;
  }
}
