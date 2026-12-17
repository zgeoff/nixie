import type { Sandbox, SandboxAdapter, SandboxSpec, ToolTargetResolver } from '@heynixie/sandbox';
import { requireSandboxSpec } from '@heynixie/sandbox';
import type { RelayServer } from '../relay/serve-relay.ts';
import { serveRelay } from '../relay/serve-relay.ts';
import type { RootProfile } from './build-create-argv.ts';
import { OWNER_LABEL, buildCreateArgv } from './build-create-argv.ts';
import { buildDockerSandbox } from './build-docker-sandbox.ts';
import { requireImage } from './require-image.ts';
import { requireDocker, runDocker } from './run-docker.ts';

export interface DockerSandboxesConfig {
  // the docker CLI, which reaches the daemon the test host is set up for
  readonly dockerPath: string;
  readonly toolTarget: ToolTargetResolver;

  // the bundled relay, which a sandbox with a tool route runs with the Bun in its image
  readonly relayScript: string;

  // null runs every exec as nobody
  readonly root: RootProfile | null;
}

// Sandboxes as hardened containers on a local Docker daemon, for tests that need real isolation on
// a host with no impd. Each one has no network; a tool route is a relay on the guest's loopback,
// standing in for impd's reverse forward.
export function startDockerSandboxes(config: DockerSandboxesConfig): SandboxAdapter {
  return {
    create: (spec) => createSandbox(config, spec),
    removeOwned: (owner) => removeOwnedSandboxes(config.dockerPath, owner),
    checkRuntime: async (signal) => {
      const outcome = await runDocker(
        config.dockerPath,
        ['version', '--format', '{{.Server.Version}}'],
        signal,
      );

      return outcome.code === 0
        ? { isReady: true, reason: null }
        : { isReady: false, reason: `the Docker daemon did not answer: ${outcome.stderr.trim()}` };
    },
  };
}

async function createSandbox(config: DockerSandboxesConfig, spec: SandboxSpec): Promise<Sandbox> {
  requireSandboxSpec(spec);

  const id = crypto.randomUUID();
  const name = `nixie-sandbox-${id}`;
  const target = { dockerPath: config.dockerPath, container: name };
  const relay: { server: RelayServer | null } = { server: null };
  const removal: { done: Promise<void> | null } = { done: null };

  const destroy = (): Promise<void> => {
    relay.server?.stop();
    removal.done ??= removeContainer(config.dockerPath, name);

    return removal.done;
  };

  await requireImage(config.dockerPath, spec.image);
  await requireDocker(config.dockerPath, 'create', buildCreateArgv(name, spec, config.root));

  const sandbox = buildDockerSandbox({ target, id, spec, destroy });

  try {
    await requireDocker(config.dockerPath, 'start', ['start', name]);

    if (spec.toolRoute) {
      relay.server = await startRelay(sandbox, config);
    }

    return sandbox;
  } catch (error) {
    await destroy();

    throw error;
  }
}

async function removeContainer(dockerPath: string, name: string): Promise<void> {
  const outcome = await runDocker(dockerPath, ['rm', '--force', '--volumes', name]);

  if (outcome.code === 0 || outcome.stderr.includes('No such container')) {
    return;
  }

  // Another rm of the same container, such as a claim's beside a run's own destroy, got there
  // first: the container is going, so wait until it is gone.
  if (outcome.stderr.includes('is already in progress')) {
    await waitUntilRemoved(dockerPath, name);

    return;
  }

  throw new Error(`docker rm of ${name} failed: ${outcome.stderr.trim()}`);
}

const REMOVAL_CHECKS = 100;
const REMOVAL_CHECK_EVERY_MS = 100;

async function waitUntilRemoved(dockerPath: string, name: string): Promise<void> {
  for (let check = 0; check < REMOVAL_CHECKS; check += 1) {
    const inspected = await runDocker(dockerPath, ['inspect', '--format', '{{.Id}}', name]);

    // docker 29 answers an inspect of a missing container with "no such object", in lower case
    if (inspected.code !== 0 && inspected.stderr.toLowerCase().includes('no such')) {
      return;
    }

    await Bun.sleep(REMOVAL_CHECK_EVERY_MS);
  }

  throw new Error(`docker rm of ${name} was still in progress after another rm began`);
}

const RELAY_PATH = '/tmp/.nixie-relay.js';
const RELAY_FRAME_LIMIT_BYTES = 16 * 1024 * 1024;

async function startRelay(sandbox: Sandbox, config: DockerSandboxesConfig): Promise<RelayServer> {
  await sandbox.copyIn([
    { path: RELAY_PATH, content: new TextEncoder().encode(config.relayScript) },
  ]);

  const stream = await sandbox.spawn({
    argv: ['bun', '--no-env-file', '--config=/dev/null', RELAY_PATH],
    maxMessageBytes: RELAY_FRAME_LIMIT_BYTES,
  });

  const server = serveRelay(
    stream,
    config.toolTarget({ id: sandbox.id, owner: sandbox.spec.owner }),
  );

  await server.ready;

  return server;
}

async function removeOwnedSandboxes(dockerPath: string, owner: string): Promise<number> {
  const listed = await requireDocker(dockerPath, 'ps', [
    'ps',
    '--all',
    '--quiet',
    '--filter',
    `label=${OWNER_LABEL}=${owner}`,
  ]);

  const ids = listed.split('\n').filter((id) => id !== '');

  for (const id of ids) {
    await removeContainer(dockerPath, id);
  }

  return ids.length;
}
