import type { Guest, RuntimeSpec, SandboxRuntime, SandboxSpec } from '@heynixie/sandbox';
import { requireSandboxSpec } from '@heynixie/sandbox';
import { buildCreateArgv } from './build-create-argv.ts';
import { buildDockerSandbox } from './build-docker-sandbox.ts';
import { removeContainer } from './remove-container.ts';
import { requireImage } from './require-image.ts';
import { requireDocker, runDocker } from './run-docker.ts';

// Docker containers as a sandbox runtime, for tests on a host with no impd. A paused container keeps
// its memory and its files. It enforces no network but none, and has no route to the host.
export function startDockerRuntime(dockerPath: string): SandboxRuntime {
  return {
    networks: ['none'],
    create: async (id, spec, route) => {
      if (route !== null) {
        throw new Error('the Docker sandbox runtime has no route to the host');
      }

      const full = toSandboxSpec(spec);

      requireSandboxSpec(full);

      await requireImage(dockerPath, spec.image);
      await requireDocker(dockerPath, 'create', buildCreateArgv(toName(id), full, null));
      await requireDocker(dockerPath, 'start', ['start', toName(id)]);

      return buildGuest(dockerPath, id, spec);
    },
    open: async (id, spec) => {
      const status = await readStatus(dockerPath, id);

      if (status === null) {
        return null;
      }

      if (status === 'paused') {
        await requireDocker(dockerPath, 'unpause', ['unpause', toName(id)]);
      }

      return buildGuest(dockerPath, id, spec);
    },
    sleep: async (id) => {
      if ((await readStatus(dockerPath, id)) === 'running') {
        await requireDocker(dockerPath, 'pause', ['pause', toName(id)]);
      }
    },
    destroy: (id) => removeContainer(dockerPath, toName(id)),
  };
}

function toSandboxSpec(spec: RuntimeSpec): SandboxSpec {
  return { image: spec.image, limits: spec.limits, owner: 'sandboxes', toolRoute: false };
}

function toName(id: string): string {
  return `nixie-sandbox-${id}`;
}

function buildGuest(dockerPath: string, id: string, spec: RuntimeSpec): Guest {
  return buildDockerSandbox({
    target: { dockerPath, container: toName(id) },
    id,
    spec: toSandboxSpec(spec),
    destroy: () => removeContainer(dockerPath, toName(id)),
  });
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
