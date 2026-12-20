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

// One imp's answer: the server that runs it, which outlives an idle sleep, and the reverse forward
// from the guest's port, which impd ends at each sleep.
interface Answering {
  readonly server: Bun.Server<undefined>;
  forward: Promise<ImpForward> | null;
}

export function buildAnswerRegistry(port: ImpPort, guestPort: number): AnswerRegistry {
  const answering = new Map<string, Answering>();

  const openForward = (name: string, entry: Answering): Promise<ImpForward> => {
    const opening = startForward(port, name, guestPort, entry.server);

    entry.forward = opening;
    void forgetWhenEnded(entry, opening);

    return opening;
  };

  return {
    listen: async (name, answer) => {
      const held = answering.get(name);

      if (held !== undefined) {
        await (held.forward ?? openForward(name, held));

        return;
      }

      const entry: Answering = {
        server: Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answer }),
        forward: null,
      };

      answering.set(name, entry);

      await openForward(name, entry);
    },
    reopen: async (name) => {
      const entry = answering.get(name);

      if (entry !== undefined) {
        await (entry.forward ?? openForward(name, entry));
      }
    },
    hush: async (name) => {
      const entry = answering.get(name);

      answering.delete(name);

      if (entry === undefined) {
        return;
      }

      const opening = entry.forward;

      entry.forward = null;

      await stopForward(opening);

      await entry.server.stop(true);
    },
  };
}

async function startForward(
  port: ImpPort,
  name: string,
  guestPort: number,
  server: Bun.Server<undefined>,
): Promise<ImpForward> {
  const target = { host: '127.0.0.1', port: server.port ?? 0 };

  const forward = port.openReverseForward(name, guestPort, (accept) => {
    startToolRelay(target, accept);
  });

  try {
    await forward.listening;

    return forward;
  } catch (error) {
    forward.stop();
    throw error;
  }
}

async function forgetWhenEnded(entry: Answering, opening: Promise<ImpForward>): Promise<void> {
  try {
    const forward = await opening;

    await forward.ended;
  } catch {}

  if (entry.forward === opening) {
    entry.forward = null;
  }
}

async function stopForward(opening: Promise<ImpForward> | null): Promise<void> {
  try {
    const forward = await opening;

    forward?.stop();
  } catch {}
}
