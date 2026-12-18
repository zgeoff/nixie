import { defineFeature } from '@heynixie/kernel';
import { oneOffSandbox } from '../one-off-sandbox.ts';
import type { OneOffKind } from '../types.ts';

// Runs programs, each in a sandbox of its own, as a code run does.
export function buildPress(kind: Partial<OneOffKind> = {}) {
  const runs = oneOffSandbox({
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    ...kind,
  });

  const kit = defineFeature<object>()({ name: 'press', subjects: {}, migrations: [] });

  return { runs, feature: kit.feature({ uses: [runs], operations: {} }) };
}
