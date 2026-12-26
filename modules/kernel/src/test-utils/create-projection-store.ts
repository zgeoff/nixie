import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { TableShapes } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import type { EventEnvelope, NewEvent, Owner, Projection, SubjectRef } from '../core-tier/types.ts';
import { createTestIDs } from './create-test-ids.ts';

export interface ProjectionStoreOptions<Tables extends TableShapes<Tables>, Row> {
  readonly owner: Owner<Tables>;
  readonly projection: Projection<Tables>;

  // Reads the rows that the projection builds.
  readonly readRows: (db: Transaction<Tables>) => Promise<readonly Row[]>;
}

interface LiveAndRebuilt<Row> {
  readonly live: readonly Row[];
  readonly rebuilt: readonly Row[];
}

export interface ProjectionStore<Row> {
  readonly append: (event: NewEvent, atMs: number) => Promise<EventEnvelope>;
  readonly erase: (
    target: { readonly eventID: string } | { readonly subject: SubjectRef },
  ) => Promise<void>;

  // The rows as the appends built them, then the rows after a rebuild from the log alone.
  readonly readLiveAndRebuilt: () => Promise<LiveAndRebuilt<Row>>;
}

// A real SQLite store and the real event log with one projection, for tests of what the projection
// builds live and after a rebuild. It runs no operation and no worker.
export async function createProjectionStore<Tables extends TableShapes<Tables>, Row>(
  options: ProjectionStoreOptions<Tables, Row>,
): Promise<ProjectionStore<Row>> {
  const store = await createTestStore([EVENTS_OWNER, options.owner]);

  const ids = createTestIDs();

  const log = openEventLog({
    keyRing: openLocalKeyRing(ids.bytes(32)),
    ids,

    // A forget that throws fails the test, where nixie itself would rebuild the rows and go on.
    projections: [buildOwnedProjections(options.owner, [options.projection], { mustForget: true })],
    inMemory: [],
  });

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);
  });

  const readRows = () =>
    store.withReadTransaction((tx) => options.readRows(options.owner.toTables(tx)));

  return {
    append: (event, atMs) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          ...event,
          payload: event.payload ?? {},
          eventID: ids.uuid(),
          atMs,
          actorID: 'actor-owner',
        }),
      ),
    erase: async (target) => {
      await store.withWriteTransaction((tx) =>
        log.erase(tx, target, { actorID: 'actor-owner', atMs: 0 }),
      );
    },
    readLiveAndRebuilt: async () => {
      const live = await readRows();

      await seedStaleProjections(store);

      const synced = await store.withWriteTransaction((tx) => log.syncProjections(tx));

      invariant(synced.kind === 'synced', () => `the rebuild failed: ${JSON.stringify(synced)}`);

      const rebuilt = await readRows();

      return { live, rebuilt };
    },
  };
}
