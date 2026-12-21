import type {
  AnswerGuest,
  Guest,
  RuntimeSpec,
  SandboxRuntime,
  SandboxSpec,
} from '@heynixie/sandbox';
import { requireSandboxSpec } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import type { StartedRelay } from '../relay/start-relay.ts';
import { startRelay } from '../relay/start-relay.ts';
import { buildCreateArgv } from './build-create-argv.ts';
import type { RootProfile } from './build-create-argv.ts';
import { buildDockerSandbox } from './build-docker-sandbox.ts';
import { removeContainer } from './remove-container.ts';
import { requireImage } from './require-image.ts';
import { requireDocker, runDocker } from './run-docker.ts';

export interface DockerRuntimeOptions {
  // the docker CLI, which reaches the daemon the test host is set up for
  readonly dockerPath: string;

  // the bundled relay, which a sandbox with an answer runs with the Bun in its image
  readonly relayScript: string;

  // Runs each sandbox as root with these folders writable, as the code image's VM does. Left out,
  // each runs as an unprivileged user.
  readonly root?: RootProfile;
}

// The sandboxes service's containers carry a name and a label of their own, so neither this
// runtime nor the older Docker sandboxes ever removes the other's.
const ID_LABEL = 'nixie.sandboxes.id';

// What answers one awake sandbox's port: a server on the host's loopback that runs the answer, and
// the relay in the guest that carries each connection to it.
interface Listener {
  readonly server: Bun.Server<undefined>;
  readonly relay: StartedRelay;
}

// Docker containers as a sandbox runtime, for tests on a host with no impd. It enforces no network
// but none. A sleep pauses the container, which keeps its tmpfs, so a sandbox's files outlive a
// nixie that dies and a sleep, and are lost when the Docker daemon restarts.
export function startDockerRuntime(options: DockerRuntimeOptions): SandboxRuntime {
  const listeners = new Map<string, Promise<Listener>>();

  const listen = async (id: string, guest: Guest, answer: AnswerGuest | null): Promise<void> => {
    if (answer === null || listeners.has(id)) {
      return;
    }

    const starting = startListener(guest, options.relayScript, answer);

    listeners.set(id, starting);

    try {
      await starting;
    } catch (error) {
      listeners.delete(id);
      throw error;
    }
  };

  // Ends the port before the sandbox pauses or goes, so a frozen relay never holds it.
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
    create: async (id, spec, answer) => {
      const full = toSandboxSpec(spec);

      requireSandboxSpec(full);

      await requireImage(options.dockerPath, spec.image);

      await requireDocker(
        options.dockerPath,
        'create',
        buildCreateArgv(
          { name: toName(id), label: `${ID_LABEL}=${id}` },
          full,
          options.root ?? null,
        ),
      );

      await requireDocker(options.dockerPath, 'start', ['start', toName(id)]);

      const guest = buildGuest(options.dockerPath, id, spec);

      await listen(id, guest, answer);

      return guest;
    },
    open: async (id, spec, answer) => {
      const status = await readStatus(options.dockerPath, id);

      if (status === null) {
        return null;
      }

      if (status === 'paused') {
        await requireDocker(options.dockerPath, 'unpause', ['unpause', toName(id)]);
      }

      const guest = buildGuest(options.dockerPath, id, spec);

      await listen(id, guest, answer);

      return guest;
    },
    sleep: async (id) => {
      await hush(id);

      if ((await readStatus(options.dockerPath, id)) === 'running') {
        await requireDocker(options.dockerPath, 'pause', ['pause', toName(id)]);
      }
    },
    destroy: async (id) => {
      await hush(id);
      await removeContainer(options.dockerPath, toName(id));
    },
  };
}

async function startListener(
  guest: Guest,
  relayScript: string,
  answer: AnswerGuest,
): Promise<Listener> {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answer });

  try {
    invariant(server.port !== undefined, 'a server on a TCP port has its port');

    const relay = await startRelay(guest, relayScript, { host: '127.0.0.1', port: server.port });

    return { server, relay };
  } catch (error) {
    await server.stop(true);

    throw error;
  }
}

async function stopListener(listener: Listener): Promise<void> {
  listener.relay.server.stop();

  await listener.relay.stream.stop();
  await listener.server.stop(true);
}

function toSandboxSpec(spec: RuntimeSpec): SandboxSpec {
  return { image: spec.image, limits: spec.limits, owner: 'sandboxes', toolRoute: false };
}

const NAME_PREFIX = 'nixie-sandboxes-';

function toName(id: string): string {
  return `${NAME_PREFIX}${id}`;
}

// A guest has no say over its sandbox's life, so it gets no destroy.
function buildGuest(dockerPath: string, id: string, spec: RuntimeSpec): Guest {
  const sandbox = buildDockerSandbox({
    target: { dockerPath, container: toName(id) },
    id,
    spec: toSandboxSpec(spec),
    destroy: () => removeContainer(dockerPath, toName(id)),
  });

  return {
    exec: sandbox.exec,
    spawn: sandbox.spawn,
    copyIn: sandbox.copyIn,
    copyOut: sandbox.copyOut,
    readFilePaths: sandbox.readFilePaths,
    readMemoryKills: sandbox.readMemoryKills,
  };
}

async function readStatus(dockerPath: string, id: string): Promise<string | null> {
  const outcome = await runDocker(dockerPath, [
    'inspect',
    '--format',
    '{{.State.Status}}',
    toName(id),
  ]);

  if (outcome.code === 0) {
    return outcome.stdout.trim();
  }

  if (outcome.stderr.toLowerCase().includes('no such')) {
    return null;
  }

  throw new Error(`docker inspect of ${toName(id)} failed: ${outcome.stderr.trim()}`);
}
