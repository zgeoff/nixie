import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import { allowAll } from '@heynixie/kernel';
import type { AnyFeature, HostPlan, Policy, Service } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createKernelTarget } from '../run/create-kernel-target.ts';
import type { ImportTarget } from '../run/types.ts';
import { openTargetStore } from './open-target-store.ts';

export interface KernelTestTarget {
  readonly target: ImportTarget;

  // The host plan the import staged with, over another store, as nixie start builds it.
  readonly buildHostPlan: (store: Store, keyRing: KeyRing) => HostPlan<readonly AnyFeature[]>;
}

export interface KernelTestTargetOptions {
  readonly features?: readonly AnyFeature[];
  readonly services?: readonly Service[];
  readonly policy?: Policy;
}

// The import target on the real kernel, with the owner and assistant roles the import brings and a
// host role it does not, a manual clock and no
// outside sends: the stand-in for the distribution's target in the import's own tests.
export function createKernelTestTarget(options: KernelTestTargetOptions = {}): KernelTestTarget {
  const clock = manualClock(1_900_000_000_000);
  const ids = createTestIDs();

  const buildHostPlan = (store: Store, keyRing: KeyRing): HostPlan<readonly AnyFeature[]> => ({
    store,
    keyRing,
    clock,
    ids,
    features: options.features ?? [],
    services: options.services ?? [],
    policy: options.policy ?? allowAll,
    policyTimeoutMs: 5000,
    actors: [
      { role: 'owner', label: 'Owner' },
      { role: 'assistant', label: 'Assistant' },
      { role: 'host', label: 'Host' },
    ],
    outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
    coreSubjects: [],
    bind: () => {},
  });

  const target = createKernelTarget({
    openKeyRing: (path) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(path))),
    }),
    openStore: openTargetStore,
    buildHostPlan,
    close: () => Promise.resolve([]),
  });

  return { target, buildHostPlan };
}
