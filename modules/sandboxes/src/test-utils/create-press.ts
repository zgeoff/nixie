import { defineFeature } from '@heynixie/kernel';
import { createDisposableUse } from '../create-disposable-use.ts';
import type { DisposableKind } from '../types.ts';

// Runs programs, each in a sandbox of its own, as a code run does.
export function createPress(kind: Partial<DisposableKind> = {}) {
  const kit = defineFeature<object>()({
    name: 'press',
    subjects: {},
    migrations: [],
    uses: {
      runs: createDisposableUse({
        name: 'run',
        image: 'press:1',
        limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
        ...kind,
      }),
    },
  });

  return { runs: kit.uses.runs, feature: kit.feature({ operations: {} }) };
}
