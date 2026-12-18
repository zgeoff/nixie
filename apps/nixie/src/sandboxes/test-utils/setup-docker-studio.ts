import { onTestFinished } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { keptSandbox, oneOffSandbox, sandboxes } from '@heynixie/sandboxes';

// The sandboxes service on real containers. The end of the test removes each one it made.
export async function setupDockerStudio() {
  const docker = startDockerRuntime('docker');

  const made = new Set<string>();

  onTestFinished(async () => {
    await Promise.all([...made].map((id) => docker.destroy(id)));
  });

  const runtime: SandboxRuntime = {
    ...docker,
    create: (id, spec, route) => {
      made.add(id);

      return docker.create(id, spec, route);
    },
  };

  const settings = { memoryMiB: 128 };

  const build = () => {
    const desktop = keptSandbox({
      name: 'desktop',
      image: TEST_IMAGE,
      limits: { vcpus: 1, memoryMiB: settings.memoryMiB, diskMiB: 1024 },
      carryOver: async (from, to) => {
        const files = await from.copyOut(['/tmp/profile']);

        await to.copyIn(files);
      },
    });

    const runs = oneOffSandbox({
      name: 'run',
      image: TEST_IMAGE,
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    });

    const kit = defineFeature<object>()({
      name: 'studio',
      subjects: {},
      migrations: [],
      uses: { desktop, runs },
    });

    const service = sandboxes({ runtime, onFailure: () => {} });

    return {
      desktop,
      runs,
      feature: kit.feature({ operations: {} }),
      service,
    };
  };

  const first = build();

  const host = await startTestHost({ features: [first.feature], services: [first.service] });

  return {
    made,
    settings,
    docker,
    first,
    restart: async () => {
      const parts = build();

      await host.restart([parts.feature], [parts.service]);

      return parts;
    },
    runText: async (guest: Guest, script: string) => {
      const result = await guest.exec({ argv: ['sh', '-c', script] });

      return new TextDecoder().decode(result.stdout.bytes).trim();
    },
  };
}
