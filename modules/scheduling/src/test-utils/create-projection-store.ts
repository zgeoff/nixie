import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { EventEnvelope, NewEvent } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { SCHEDULING_MIGRATIONS } from '../schema/scheduling-migrations.ts';
import { timerProjection } from '../timers/timer-projection.ts';
import type { SchedulingTables } from '../types.ts';

// A real SQLite store and the real event log with this feature's projection, for tests of what the
// projection builds live and after a rebuild. It runs no operation and no worker.
export async function createProjectionStore() {
  const owner = buildOwner<SchedulingTables>('scheduling', SCHEDULING_MIGRATIONS);

  const store = await createTestStore([EVENTS_OWNER, owner]);

  const ids = createTestIDs();
  const rootKey = ids.bytes(32);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [buildOwnedProjections(owner, [timerProjection])],
    inMemory: [],
  });

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);
  });

  return {
    store,
    append: (event: NewEvent, atMs: number): Promise<EventEnvelope> =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          ...event,
          payload: event.payload ?? {},
          eventID: ids.uuid(),
          atMs,
          actorID: 'actor-owner',
        }),
      ),
    erase: (
      target: { readonly eventID: string } | { readonly subject: EventEnvelope['subject'] },
    ) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, target, { actorID: 'actor-owner', atMs: 0 }),
      ),
    readRows: () =>
      store.withReadTransaction((tx) =>
        owner.toTables(tx).selectFrom('scheduling_timers').selectAll().execute(),
      ),
    rebuild: async (): Promise<void> => {
      await seedStaleProjections(store);

      const synced = await store.withWriteTransaction((tx) => log.syncProjections(tx));

      invariant(synced.kind === 'synced', () => `the rebuild failed: ${JSON.stringify(synced)}`);
    },
  };
}
