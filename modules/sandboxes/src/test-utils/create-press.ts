import { defineFeature } from '@heynixie/kernel';
import { createDisposableUse } from '../create-disposable-use.ts';
import type { DisposableKind } from '../types.ts';

// Runs programs, each in a sandbox of its own: a run waits for a free slot, and a proof is refused
// when every slot is taken, as a code run is.
export function createPress(kind: Partial<Omit<DisposableKind, 'whenFull'>> = {}) {
  const shared = { image: 'press:1', limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 } };

  const kit = defineFeature<object>()({
    name: 'press',
    subjects: {},
    migrations: [],
    uses: {
      runs: createDisposableUse({ name: 'run', ...shared, ...kind }),
      proofs: createDisposableUse({ name: 'proof', ...shared, ...kind, whenFull: 'refuse' }),
    },
  });

  return {
    runs: kit.uses.runs,
    proofs: kit.uses.proofs,
    feature: kit.feature({ operations: {} }),
  };
}
