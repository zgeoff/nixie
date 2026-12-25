import type { AnswerGuest, Guest, HostForward, SandboxRuntime } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT, requireSandboxSpec } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import type { StartedRelay } from '../relay/start-relay.ts';
import { startRelay } from '../relay/start-relay.ts';
import { buildCreateArgv } from './build-create-argv.ts';
import type { MachineProfile, RootProfile } from './build-create-argv.ts';
import { buildDockerGuest } from './build-docker-guest.ts';
import { makeTurns } from './make-turns.ts';
import { removeContainer } from './remove-container.ts';
import { requireImage } from './require-image.ts';
import { askDocker, requireDocker } from './run-docker.ts';
import { takeImage } from './take-image.ts';

// Opens the server on this host that runs one sandbox's answer.
export type ServeAnswer = (options: Bun.Serve.Options<undefined>) => Bun.Server<undefined>;

export interface DockerRuntimeOptions {
  // the docker CLI, which reaches the daemon the test host is set up for
  readonly dockerPath: string;

  // the bundled relay, which a sandbox with an answer runs with the Bun in its image
  readonly relayScript: string;

  // Runs each sandbox as root with these folders writable, as the code image's VM does, or as a
  // machine of its own, as the computer's does. Left out, each runs as an unprivileged user.
  readonly root?: RootProfile | MachineProfile;

  // Left out, Bun's own.
  readonly serve?: ServeAnswer;
}

// Names a container's sandbox ID, so a person can tell which containers are nixie's.
const ID_LABEL = 'nixie.sandboxes.id';

// What one awake sandbox's ports reach: a server on the host's loopback that runs the answer, and a
// relay in the guest for each port that carries its connections to the host.
interface Listener {
  readonly server: Bun.Server<undefined> | null;
  readonly relays: readonly StartedRelay[];
}

// What a sandbox reaches of this host.
interface GuestWays {
  readonly answer: AnswerGuest | null;
  readonly forwards: readonly HostForward[];
}

const HUSH_WAIT_MS = 5000;

// Docker containers as a sandbox runtime, for tests on a host with no impd. No container has a network,
// so one with public access reaches only its forwards. A sleep pauses the container, which keeps its tmpfs, so a sandbox's files outlive a
// nixie that dies and a sleep, and are lost when the Docker daemon restarts.
export function startDockerRuntime(options: DockerRuntimeOptions): SandboxRuntime {
  const listeners = new Map<string, Promise<Listener>>();

  // A call that overlaps another for the same sandbox could pause it while the other still runs a
  // command in it, and that command would never end.
  const turns = makeTurns();

  const listen = async (
    id: string,
    guest: Guest,
    ways: GuestWays,
    signal: AbortSignal,
  ): Promise<void> => {
    if (ways.answer === null && ways.forwards.length === 0) {
      return;
    }

    if (listeners.has(id)) {
      // A forward can lead to another port than the last time, and an answer stays as it is.
      if (ways.forwards.length === 0) {
        return;
      }

      await hush(id);
    }

    const starting = startListener(guest, options, ways);

    listeners.set(id, starting);
    void forgetFailed(id, starting);

    // A destroy ends the wait, and closes the listener once its relay went with the container.
    await waitUnlessAborted(starting, signal);
  };

  const forgetFailed = async (id: string, starting: Promise<Listener>): Promise<void> => {
    const [settled] = await Promise.allSettled([starting]);

    if (settled.status === 'rejected' && listeners.get(id) === starting) {
      listeners.delete(id);
    }
  };

  // Ends the port before the sandbox pauses, so a frozen relay never holds it.
  const hush = async (id: string): Promise<void> => {
    const listening = listeners.get(id);

    listeners.delete(id);

    const [settled] = await Promise.allSettled([listening]);

    if (settled.status === 'fulfilled' && settled.value !== undefined) {
      await stopListener(settled.value);
    }
  };

  return {
    networks: ['none', 'public'],
    create: (id, spec, answer, forwards = []) =>
      turns.runInTurn(id, async (signal) => {
        requireSandboxSpec(spec);

        await requireImage(options.dockerPath, spec.image);

        signal.throwIfAborted();

        const names = { name: toName(id), label: `${ID_LABEL}=${id}` };
        const argv = buildCreateArgv(names, spec, options.root ?? null);

        const [made] = await Promise.allSettled([
          requireDocker(options.dockerPath, 'create', argv),
        ]);

        // A destroy may have looked for the container before Docker made it, and a create that failed
        // may have made it first.
        if (signal.aborted) {
          await removeContainer(options.dockerPath, toName(id));

          throw signal.reason;
        }

        if (made.status === 'rejected') {
          throw made.reason;
        }

        await requireDocker(options.dockerPath, 'start', ['start', toName(id)], signal);

        const guest = buildDockerGuest({ dockerPath: options.dockerPath, container: toName(id) });

        await listen(id, guest, { answer, forwards }, signal);

        return guest;
      }),
    open: (id, _spec, answer, forwards = []) =>
      turns.runInTurn(id, async (signal) => {
        const status = await readStatus(options.dockerPath, id, signal);

        if (status === null) {
          return null;
        }

        if (status === 'paused') {
          await requireDocker(options.dockerPath, 'unpause', ['unpause', toName(id)], signal);
        }

        const guest = buildDockerGuest({ dockerPath: options.dockerPath, container: toName(id) });

        await listen(id, guest, { answer, forwards }, signal);

        return guest;
      }),
    sleep: (id) =>
      turns.runInTurn(id, async (signal) => {
        await hush(id);

        if ((await readStatus(options.dockerPath, id, signal)) === 'running') {
          await requireDocker(options.dockerPath, 'pause', ['pause', toName(id)], signal);
        }
      }),
    destroy: (id) =>
      turns.cutIn(id, async () => {
        // The container goes first, because its relay ends with it. A relay that hangs all the same
        // closes in its own time.
        await removeContainer(options.dockerPath, toName(id));

        await Promise.race([hush(id), Bun.sleep(HUSH_WAIT_MS)]);
      }),
    ping: async (signal) => {
      await requireDocker(
        options.dockerPath,
        'version',
        ['version', '--format', '{{.Server.Version}}'],
        signal,
      );
    },
    takeImage: (image, signal) => takeImage(options.dockerPath, image, signal),
  };
}

async function startListener(
  guest: Guest,
  options: Pick<DockerRuntimeOptions, 'relayScript' | 'serve'>,
  ways: GuestWays,
): Promise<Listener> {
  const server = ways.answer === null ? null : serveAnswer(ways.answer, options.serve ?? Bun.serve);
  const relays: StartedRelay[] = [];

  try {
    // One after another, because each writes the same script into the guest first.
    for (const forward of [...toAnswerForward(server), ...ways.forwards]) {
      const target = { host: '127.0.0.1', port: forward.hostPort };

      const relay = await startRelay(guest, options.relayScript, forward.guestPort, target);

      relays.push(relay);
    }

    return { server, relays };
  } catch (error) {
    await stopListener({ server, relays });

    throw error;
  }
}

function serveAnswer(answer: AnswerGuest, serve: ServeAnswer): Bun.Server<undefined> {
  return serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answer,

    // Never Bun's own error page and print, which hold file paths, source and the request.
    development: false,
    error: () => new Response(null, { status: 500 }),
  });
}

function toAnswerForward(server: Bun.Server<undefined> | null): readonly HostForward[] {
  if (server === null) {
    return [];
  }

  invariant(server.port !== undefined, 'a server on a TCP port has its port');

  return [{ guestPort: GUEST_TOOL_PORT, hostPort: server.port }];
}

async function stopListener(listener: Listener): Promise<void> {
  for (const relay of listener.relays) {
    relay.server.stop();
  }

  await Promise.all(listener.relays.map((relay) => relay.stream.stop()));
  await listener.server?.stop(true);
}

async function waitUnlessAborted(work: Promise<unknown>, signal: AbortSignal): Promise<void> {
  const aborted = Promise.withResolvers<never>();

  const onAbort = (): void => {
    aborted.reject(signal.reason);
  };

  signal.addEventListener('abort', onAbort, { once: true });

  try {
    await Promise.race([work, aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

const NAME_PREFIX = 'nixie-sandboxes-';

function toName(id: string): string {
  return `${NAME_PREFIX}${id}`;
}

async function readStatus(
  dockerPath: string,
  id: string,
  signal: AbortSignal,
): Promise<string | null> {
  const outcome = await askDocker(
    dockerPath,
    ['inspect', '--format', '{{.State.Status}}', toName(id)],
    signal,
  );

  if (outcome.code === 0) {
    return outcome.stdout.trim();
  }

  if (/no such (?:container|object)/iu.test(outcome.stderr)) {
    return null;
  }

  throw new Error(`docker inspect of ${toName(id)} failed: ${outcome.stderr.trim()}`);
}
