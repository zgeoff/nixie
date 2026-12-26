import { onTestFinished } from 'bun:test';
import type { SandboxRuntime } from '@heynixie/sandbox';
import type { RootProfile } from '../docker/build-create-argv.ts';
import { startDockerRuntime } from '../docker/start-docker-runtime.ts';
import type { ServeAnswer } from '../docker/start-docker-runtime.ts';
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

  onTestFinished(() => destroyTestSandboxes(made, docker.destroy));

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

// Wait for every removal before the next test starts, even when Docker refuses one.
export async function destroyTestSandboxes(
  made: ReadonlySet<string>,
  destroy: SandboxRuntime['destroy'],
): Promise<void> {
  const results = await Promise.allSettled(
    [...made].map(async (id) => {
      await destroy(id);
    }),
  );

  const failures: unknown[] = [];

  for (const result of results) {
    if (result.status === 'rejected') {
      failures.push(result.reason);
    }
  }

  if (failures.length === 1) {
    throw failures[0];
  }

  if (failures.length > 1) {
    throw new AggregateError(failures, 'Docker failed to remove test sandboxes');
  }
}
