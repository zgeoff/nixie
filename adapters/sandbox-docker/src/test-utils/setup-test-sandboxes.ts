import { onTestFinished } from 'bun:test';
import type { Sandbox, SandboxAdapter, SandboxSpec, ToolTargetResolver } from '@heynixie/sandbox';
import type { RootProfile } from '../docker/build-create-argv.ts';
import { startDockerSandboxes } from '../docker/start-docker-sandboxes.ts';

// Bun's slim image at the digest the nixie image pins, which the guest tests run in. Google's public
// cache of Docker Hub serves the same digest, which CI runners can pull when Docker Hub answers 429.
export const TEST_IMAGE =
  'mirror.gcr.io/oven/bun@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643';

export interface TestSandboxes {
  readonly adapter: SandboxAdapter;

  // creates a sandbox that the end of the test destroys
  readonly create: (spec: SandboxSpec) => Promise<Sandbox>;
}

const built: { relay: Promise<string> | null } = { relay: null };

// Real isolation for a test on a host with Docker and no impd: the Docker test sandboxes, whose
// every sandbox is destroyed when the test finishes.
// A root profile runs execs as root, as impd's VM does for an image that drops to its own user.
export async function setupTestSandboxes(
  toolTarget: ToolTargetResolver,
  root: RootProfile | null = null,
): Promise<TestSandboxes> {
  built.relay ??= bundleRelay();

  const adapter = startDockerSandboxes({
    dockerPath: 'docker',
    toolTarget,
    relayScript: await built.relay,
    root,
  });

  return {
    adapter,
    create: async (spec) => {
      const sandbox = await adapter.create(spec);

      onTestFinished(() => sandbox.destroy());

      return sandbox;
    },
  };
}

const RELAY_ENTRY = new URL('../relay/relay-main.ts', import.meta.url).pathname;

async function bundleRelay(): Promise<string> {
  const output = await Bun.build({ entrypoints: [RELAY_ENTRY], target: 'bun' });

  const [bundle] = output.outputs;

  if (!output.success || bundle === undefined) {
    throw new Error(
      `the relay did not bundle: ${output.logs.map((entry) => entry.message).join('\n')}`,
    );
  }

  return bundle.text();
}
