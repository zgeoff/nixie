import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import { allowAll, listOperations, openInstallation } from '@heynixie/kernel';
import type {
  Actor,
  AnyFeature,
  ImportedActor,
  OperationMap,
  Policy,
  Service,
  StartResult,
} from '@heynixie/kernel';
import { createTestIDs, manualClock, startInstalledHost } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createKernelTarget } from '../run/create-kernel-target.ts';
import type { ImportTarget } from '../run/types.ts';
import { openTargetStore } from './open-target-store.ts';

export interface StartImportedOptions {
  readonly mode?: 'start' | 'install';
  readonly importedActors?: readonly ImportedActor[];

  // Fresh ones, so only what the store holds survives. Left out, the ones the import ran with.
  readonly features?: readonly AnyFeature[];
  readonly services?: readonly Service[];
}

export interface KernelTestTarget {
  readonly target: ImportTarget;

  // Starts the imported store with the same parts, as nixie start does. The store stays open after
  // the host stops.
  readonly startImported: (
    store: Store,
    keyRing: KeyRing,
    options?: StartImportedOptions,
  ) => Promise<StartResult<OperationMap>>;
}

export interface KernelTestTargetOptions {
  readonly features?: readonly AnyFeature[];

  // Builds more features once the import has its actors, as a distribution does.
  readonly buildFeatures?: (actors: Readonly<Record<string, Actor>>) => readonly AnyFeature[];
  readonly services?: readonly Service[];
  readonly policy?: Policy;
}

// The owner and assistant roles the import brings, and a host role it doesn't.
const ROLES = { owner: 'Owner', assistant: 'Assistant', host: 'Host' };

// The import target on the real kernel, with a manual clock and no outside sends: the stand-in for
// the distribution's target in the import's own tests.
export function createKernelTestTarget(options: KernelTestTargetOptions = {}): KernelTestTarget {
  const platform = {
    clock: manualClock(1_900_000_000_000),
    ids: createTestIDs(),
    roles: ROLES,
  };

  const held = { features: options.features ?? [] };
  const services = options.services ?? [];
  const policy = options.policy ?? allowAll;

  const target = createKernelTarget({
    openKeyRing: (path) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(path))),
    }),
    openStore: openTargetStore,
    open: async (store, keyRing, importedActors) => {
      const installation = await openInstallation(store, {
        ...platform,
        keyRing,
        mode: 'stage',
        importedActors,
      });

      if (installation.kind === 'refused') {
        return installation;
      }

      const features = [...held.features, ...(options.buildFeatures?.(installation.actors) ?? [])];

      held.features = features;

      return {
        kind: 'opened',
        installation,
        setUp: {
          features,
          services,
          capabilities: {
            rows: listOperations(features, services).map((operation) => operation.name),
          },
          policy,
          outbox: () => Promise.resolve({ kind: 'delivered' }),
        },
      };
    },
    close: () => Promise.resolve([]),
  });

  return {
    target,
    startImported: (store, keyRing, start = {}) =>
      startInstalledHost(
        { ...store, close: () => Promise.resolve() },
        { ...platform, keyRing, ...held, services, policy, ...start },
      ),
  };
}
