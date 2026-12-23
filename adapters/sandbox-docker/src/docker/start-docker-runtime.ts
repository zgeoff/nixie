import type { AnswerGuest, Guest, SandboxRuntime } from '@heynixie/sandbox';
import { requireSandboxSpec } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import type { StartedRelay } from '../relay/start-relay.ts';
import { startRelay } from '../relay/start-relay.ts';
import { buildCreateArgv } from './build-create-argv.ts';
import type { RootProfile } from './build-create-argv.ts';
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

  // Runs each sandbox as root with these folders writable, as the code image's VM does. Left out,
  // each runs as an unprivileged user.
  readonly root?: RootProfile;

  // Left out, Bun's own.
  readonly serve?: ServeAnswer;
}

// Names a container's sandbox ID, so a person can tell which containers are nixie's.
const ID_LABEL = 'nixie.sandboxes.id';

// What answers one awake sandbox's port: a server on the host's loopback that runs the answer, and
// the relay in the guest that carries each connection to it.
interface Listener {
  readonly server: Bun.Server<undefined>;
  readonly relay: StartedRelay;
}

const HUSH_WAIT_MS = 5000;

// Docker containers as a sandbox runtime, for tests on a host with no impd. It enforces no network
// but none. A sleep pauses the container, which keeps its tmpfs, so a sandbox's files outlive a
// nixie that dies and a sleep, and are lost when the Docker daemon restarts.
export function startDockerRuntime(options: DockerRuntimeOptions): SandboxRuntime {
  const listeners = new Map<string, Promise<Listener>>();

  // A call that overlaps another for the same sandbox could pause it while the other still runs a
  // command in it, and that command would never end.
  const turns = makeTurns();

  const listen = async (
    id: string,
    guest: Guest,
    answer: AnswerGuest | null,
    signal: AbortSignal,
  ): Promise<void> => {
    if (answer === null || listeners.has(id)) {
      return;
    }

    const starting = startListener(guest, options, answer);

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
    networks: ['none'],
    create: (id, spec, answer) =>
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

        await listen(id, guest, answer, signal);

        return guest;
      }),
    open: (id, _spec, answer) =>
      turns.runInTurn(id, async (signal) => {
        const status = await readStatus(options.dockerPath, id, signal);

        if (status === null) {
          return null;
        }

        if (status === 'paused') {
          await requireDocker(options.dockerPath, 'unpause', ['unpause', toName(id)], signal);
        }

        const guest = buildDockerGuest({ dockerPath: options.dockerPath, container: toName(id) });

        await listen(id, guest, answer, signal);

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
  answer: AnswerGuest,
): Promise<Listener> {
  const serve = options.serve ?? Bun.serve;

  const server = serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answer,

    // Never Bun's own error page and print, which hold file paths, source and the request.
    development: false,
    error: () => new Response(null, { status: 500 }),
  });

  try {
    invariant(server.port !== undefined, 'a server on a TCP port has its port');

    const relay = await startRelay(guest, options.relayScript, {
      host: '127.0.0.1',
      port: server.port,
    });

    return { server, relay };
  } catch (error) {
    await server.stop(true);

    throw error;
  }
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

async function stopListener(listener: Listener): Promise<void> {
  listener.relay.server.stop();

  await listener.relay.stream.stop();
  await listener.server.stop(true);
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
