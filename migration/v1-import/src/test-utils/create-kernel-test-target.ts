import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import { allowAll, openInstallation, startHost } from '@heynixie/kernel';
import type { AnyFeature, HostPlan, InstallationRefused, Policy, Service } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createKernelTarget } from '../run/create-kernel-target.ts';
import type { ImportTarget } from '../run/types.ts';
import { openTargetStore } from './open-target-store.ts';

type Started = Awaited<ReturnType<typeof startHost<readonly AnyFeature[], readonly Service[]>>>;

export interface KernelTestTarget {
  readonly target: ImportTarget;

  // Opens the imported installation over another store and starts it, as nixie start does. The
  // host closes the store when it stops, and the store when the installation refuses.
  readonly startImported: (
    store: Store,
    keyRing: KeyRing,
  ) => Promise<Started | InstallationRefused>;
}

export interface KernelTestTargetOptions {
  readonly features?: readonly AnyFeature[];
  readonly services?: readonly Service[];
  readonly policy?: Policy;
}

// The roles the import brings, owner and assistant, and a host role it does not.
const ROLES = { owner: 'Owner', assistant: 'Assistant', host: 'Host' };

// The import target on the real kernel, with a manual clock and no outside sends: the stand-in for
// the distribution's target in the import's own tests.
export function createKernelTestTarget(options: KernelTestTargetOptions = {}): KernelTestTarget {
  const clock = manualClock(1_900_000_000_000);
  const ids = createTestIDs();

  const plan: HostPlan<readonly AnyFeature[], readonly Service[]> = {
    features: options.features ?? [],
    services: options.services ?? [],
    policy: options.policy ?? allowAll,
    policyTimeoutMs: 5000,
    scrubText: (text) => text,
    outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
  };

  const target = createKernelTarget({
    openKeyRing: (path) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(path))),
    }),
    openStore: openTargetStore,
    clock,
    ids,
    roles: ROLES,
    build: () => plan,
    close: () => Promise.resolve([]),
  });

  return {
    target,
    startImported: async (store, keyRing) => {
      const installation = await openInstallation(store, { keyRing, clock, ids, roles: ROLES });

      if (installation.kind === 'refused') {
        await store.close();

        return installation;
      }

      return startHost(installation, plan);
    },
  };
}
