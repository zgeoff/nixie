import { onTestFinished } from 'bun:test';
import type { Sandbox, SandboxAdapter, SandboxSpec, ToolTargetResolver } from '../types.ts';
import { startDockerSandboxes } from './docker/start-docker-sandboxes.ts';

// Bun's slim image at the digest the nixie image pins, which the guest tests run in.
export const TEST_IMAGE =
  'oven/bun@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643';

export interface TestSandboxes {
  readonly adapter: SandboxAdapter;

  // creates a sandbox that the end of the test destroys
  readonly create: (spec: SandboxSpec) => Promise<Sandbox>;
}

const built: { relay: Promise<string> | null } = { relay: null };

// Real isolation for a test on a host with Docker and no impd: the Docker test sandboxes, whose
// every sandbox is destroyed when the test finishes.
export async function setupTestSandboxes(toolTarget: ToolTargetResolver): Promise<TestSandboxes> {
  built.relay ??= bundleRelay();

  const adapter = startDockerSandboxes({
    dockerPath: 'docker',
    toolTarget,
    relayScript: await built.relay,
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

const RELAY_ENTRY = new URL('relay/relay-main.ts', import.meta.url).pathname;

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
