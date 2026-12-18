import { onTestFinished } from 'bun:test';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import type { EraseTarget } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import {
  activateImport,
  allowAll,
  readInstallation,
  stageImport,
  startHostPlan,
} from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import type { VersionsResult } from '../types.ts';
import { buildGarden } from './build-garden.ts';
import type { Bed, BedChange, BedRead, GardenTables } from './build-garden.ts';

type RawTables = Record<string, Record<string, unknown>>;

const OWNER_ROLE = { role: 'owner', label: 'Owner' };
const OWNER_ID = 'owner';

const GARDEN_TABLES = [
  'garden_bed_items',
  'garden_bed_versions',
  'garden_bed_changes',
  'garden_bed_flags',
];

// The garden feature on a store the test stages itself, as an import does. The test holds the key,
// so it can erase through the log, and start a second host on the same store, which rebuilds each
// projection the log marks stale.
export async function stageGarden() {
  const hosts: { readonly stop: () => Promise<unknown> }[] = [];

  // Registered before the store's own close, so each host stops before the store closes.
  onTestFinished(async () => {
    for (const host of hosts) {
      await host.stop();
    }
  });

  const migrations = buildGarden().migrations;
  const gardenOwner = buildOwner<GardenTables>('garden', migrations);
  const rawOwner = buildOwner<RawTables>('garden', []);

  const store = await createTestStore([EVENTS_OWNER, gardenOwner]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const clock = manualClock(0);
  const ids = createTestIDs();

  const log = openEventLog({
    keyRing,
    ids,
    projections: [buildOwnedProjections(gardenOwner, buildGarden().feature.projections)],
    inMemory: [],
  });

  const garden = buildGarden();
  const plan = { store, keyRing, clock, ids, features: [garden.feature], actors: [OWNER_ROLE] };

  const staged = await stageImport(plan, [{ role: 'owner', id: OWNER_ID, label: 'Owner' }]);

  invariant(staged.kind === 'staged', () => `the store did not stage: ${JSON.stringify(staged)}`);

  const startGardenHost = async () => {
    const installation = await readInstallation(store);

    if (installation?.state === 'staged') {
      const activated = await activateImport(plan, { sourceFingerprint: 'garden', manifest: {} });

      invariant(
        activated.kind === 'activated',
        () => `no activation: ${JSON.stringify(activated)}`,
      );
    }

    const started = await startHostPlan(
      {
        ...plan,
        store: { ...store, close: () => Promise.resolve() },
        features: [buildGarden().feature],
        policy: allowAll,
        policyTimeoutMs: 5000,
        outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
        coreSubjects: [],
        bind: () => {},
      },
      { mode: 'start' },
    );

    invariant(
      started.kind === 'started',
      () => `the host did not start: ${JSON.stringify(started)}`,
    );

    hosts.push(started.host);

    const owner = started.host.actors.get('owner');

    invariant(owner !== undefined, 'the installation holds no owner');

    return started.host.capabilityAllExcept(owner, []);
  };

  let capability: Awaited<ReturnType<typeof startGardenHost>> | null = null;

  const readCapability = () => {
    invariant(capability !== null, 'start the garden host first');

    return capability;
  };

  return {
    clock,
    importRecords: (records: readonly ImportRecord[]) =>
      staged.write((tx, stagedLog) => importEvents(tx, stagedLog, records)),
    start: async () => {
      capability = await startGardenHost();
    },
    restart: async () => {
      await seedStaleProjections(store);

      // Emptied through the projection's own reset, so only the rebuild the stale mark starts can
      // fill them again.
      await store.withWriteTransaction((tx) =>
        buildGarden().beds.projection.reset(gardenOwner.toTables(tx)),
      );

      capability = await startGardenHost();
    },
    change: async (input: BedChange): Promise<VersionsResult<Bed>> => {
      const result = await readCapability().act('garden.bed-change', input);

      invariant(result.kind === 'done', () => `the change did not run: ${JSON.stringify(result)}`);

      return result.value;
    },
    read: async (id: string, version?: number): Promise<BedRead> => {
      const input = version === undefined ? { id } : { id, version };

      const result = await readCapability().act('garden.bed-read', input);

      invariant(result.kind === 'done', () => `the read did not run: ${JSON.stringify(result)}`);

      return result.value;
    },
    list: async (
      filter: {
        readonly state?: 'active' | 'retired' | 'any';
        readonly flag?: 'watered' | 'shaded';
      } = {},
    ) => {
      const result = await readCapability().act('garden.bed-list', filter);

      invariant(result.kind === 'done', () => `the list did not run: ${JSON.stringify(result)}`);

      return result.value;
    },
    erase: (target: EraseTarget) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, target, { actorID: OWNER_ID, atMs: clock.now() }),
      ),
    readTables: (): Promise<readonly (readonly Record<string, unknown>[])[]> =>
      store.withReadTransaction(async (tx) => {
        const rows: (readonly Record<string, unknown>[])[] = [];

        for (const table of GARDEN_TABLES) {
          const tableRows = await rawOwner.toTables(tx).selectFrom(table).selectAll().execute();

          rows.push(tableRows);
        }

        return rows;
      }),
  };
}
