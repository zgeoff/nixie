import { onTestFinished } from 'bun:test';
import type { Sandbox, SandboxAdapter, SandboxSpec, ToolTargetResolver } from '@heynixie/sandbox';
import type { RootProfile } from '../docker/build-create-argv.ts';
import { startDockerSandboxes } from '../docker/start-docker-sandboxes.ts';
import { readRelayScript } from './read-relay-script.ts';

export interface TestSandboxes {
  readonly adapter: SandboxAdapter;

  // creates a sandbox that the end of the test destroys
  readonly create: (spec: SandboxSpec) => Promise<Sandbox>;
}

// Real isolation for a test on a host with Docker and no impd: the Docker test sandboxes, whose
// every sandbox is destroyed when the test finishes.
// A root profile runs execs as root, as impd's VM does for an image that drops to its own user.
export async function setupTestSandboxes(
  toolTarget: ToolTargetResolver,
  root: RootProfile | null = null,
): Promise<TestSandboxes> {
  const adapter = startDockerSandboxes({
    dockerPath: 'docker',
    toolTarget,
    relayScript: await readRelayScript(),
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
