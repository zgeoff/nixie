import type { SandboxRuntime } from '@heynixie/sandbox';
import { registerTestCleanup } from '@zgeoff/testing';
import type { RootProfile } from '../docker/build-create-argv.ts';
import { startDockerRuntime } from '../docker/start-docker-runtime.ts';
import type { ServeAnswer } from '../docker/start-docker-runtime.ts';
import { destroyTestSandboxes } from './destroy-test-sandboxes.ts';
import { readRelayScript } from './read-relay-script.ts';

export interface TestRuntime {
  readonly runtime: SandboxRuntime;

  // The ID of each sandbox the runtime was asked to make.
  readonly made: ReadonlySet<string>;
}

// The Docker sandbox runtime, whose every container the end of the test removes. A root profile
// runs each sandbox as root, as the code image's VM does.
export async function setupTestRuntime(
  root?: RootProfile,
  serve: ServeAnswer = Bun.serve,
): Promise<TestRuntime> {
  const docker = startDockerRuntime({
    dockerPath: 'docker',
    relayScript: await readRelayScript(),
    serve,
    ...(root === undefined ? {} : { root }),
  });

  const made = new Set<string>();

  registerTestCleanup(() => destroyTestSandboxes(made, docker.destroy));

  return {
    made,
    runtime: {
      ...docker,
      create: (id, spec, answer, forwards) => {
        made.add(id);

        return docker.create(id, spec, answer, forwards);
      },
    },
  };
}
