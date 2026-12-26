import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import type { FileStorage } from '@heynixie/files';
import { allowAll, openInstallation, startHost } from '@heynixie/kernel';
import type {
  Actor,
  Feature,
  HostPlan,
  Import,
  PassNetwork,
  Policy,
  Service,
} from '@heynixie/kernel';
import { buildTestCapabilities, createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import type { InstallationRefused } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { createKernelTarget } from '../run/create-kernel-target.ts';
import type { ImportTarget } from '../run/types.ts';
import { createNoFiles } from './create-no-files.ts';
import { openTargetStore } from './open-target-store.ts';
import { openTestFiles } from './open-test-files.ts';

type Started<Features extends readonly Feature[]> = Awaited<
  ReturnType<typeof startHost<Features, readonly Service[]>>
>;

export interface KernelTestTarget<Features extends readonly Feature[]> {
  readonly target: ImportTarget;

  // The clock that the import and each started host read.
  readonly clock: ReturnType<typeof manualClock>;

  // Opens the imported installation over another store and starts it with fresh features, as nixie
  // start does. The host closes the store when it stops, and this closes it when the installation
  // refuses.
  readonly startImported: (
    store: Store,
    keyRing: KeyRing,
  ) => Promise<Started<Features> | InstallationRefused>;
}

// The roles the import brings, owner and assistant, and a host role it does not.
const ROLES = { owner: 'Owner', assistant: 'Assistant', host: 'Host' };

type TestActors = Readonly<Record<keyof typeof ROLES, Actor>>;

export interface KernelTestTargetOptions<Features extends readonly Feature[]> {
  readonly features?: Features;
  readonly services?: readonly Service[];

  // Builds the features and the services for the installation's actors over the storage of the
  // files, as a distribution does, in place of the two above.
  readonly build?: (
    actors: TestActors,
    files: FileStorage,
  ) => {
    readonly features: Features;
    readonly services: readonly Service[];
  };
  readonly policy?: Policy;

  // What fills a new installation, as a distribution's starter rules do.
  readonly imports?: readonly Import<keyof typeof ROLES>[];

  // The clock of the import and of each host that startImported starts, for a test that moves it.
  readonly clock?: ReturnType<typeof manualClock>;

  // The way out to a stand-in for an outside system. Left out, nothing is reached.
  readonly network?: PassNetwork;
}

// The import target on the real kernel, with a manual clock and no outside sends: the stand-in for
// the distribution's target in the import's own tests.
export function createKernelTestTarget<const Features extends readonly Feature[] = readonly []>(
  options: KernelTestTargetOptions<Features> = {},
): KernelTestTarget<Features> {
  const clock = options.clock ?? manualClock(1_900_000_000_000);
  const ids = createTestIDs();

  // The files of the last import, which a start then reads.
  const held = { files: createNoFiles() };

  const plan = (actors: TestActors, files: FileStorage): HostPlan<Features | readonly []> => {
    const built = options.build?.(actors, files);
    const features = built?.features ?? options.features ?? [];
    const services = built?.services ?? options.services ?? [];

    return {
      features,
      services,
      capabilities: buildTestCapabilities(features, services),
      policy: options.policy ?? allowAll,
      policyTimeoutMs: 5000,
      yourActorID: actors.owner.id,
      whenUnknown: { read: 'fail' as const, change: 'ask' as const },
      scrubText: (text) => text,
      scrubPayload: (event) => event.payload,
      outbox: () => Promise.resolve({ kind: 'delivered' }),
      log: () => {},
      ...(options.network === undefined ? {} : { network: options.network }),
    };
  };

  const target = createKernelTarget({
    openKeyRing: (path) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(path))),
    }),
    openStore: openTargetStore,
    openFiles: (paths) => {
      const opened = openTestFiles(paths);

      held.files = opened.storage;

      return opened;
    },
    clock,
    ids,
    roles: ROLES,
    build: (actors, files) => ({ plan: plan(actors, files), imports: options.imports ?? [] }),
    close: () => Promise.resolve([]),
  });

  return {
    target,
    clock,
    startImported: async (store, keyRing) => {
      const installation = await openInstallation(store, {
        keyRing,
        clock,
        ids,
        roles: ROLES,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      if (installation.kind === 'refused') {
        await store.close();

        return installation;
      }

      return startHost(installation, plan(installation.actors, held.files));
    },
  };
}
