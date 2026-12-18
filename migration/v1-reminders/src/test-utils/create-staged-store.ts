import type { Projection, SubjectRef } from '@heynixie/events';
import { buildOwnedProjections, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { importEvents } from '@heynixie/events/import';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { reminders } from '@heynixie/reminders';
import { timers } from '@heynixie/scheduling';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';

type TablesOf<Projections> = Projections extends readonly Projection<infer Tables>[]
  ? Tables
  : never;

// A real store and event log with the reminders and scheduling tables and projections, behind the
// staged surface an importer gets. An import folds each event into these projections, and
// syncProjections replays the log into them again, as a start does after a projection changes.
export async function createStagedStore() {
  const service = timers();
  const timerOwner = service.owner;

  invariant(timerOwner !== undefined, 'the timers service owns its tables');

  const timing = { feature: timerOwner };

  const reminding = reminders({
    deliver: () => Promise.resolve({ kind: 'accepted', receipt: 'unused' }),
    seesAll: () => true,
  });

  const schemas = listOwnerSchemas([reminding.feature, timing.feature]);

  const store = await createTestStore(schemas);

  const remindersSchema = schemas.find((schema) => schema.name === 'reminders');
  const schedulingSchema = schemas.find((schema) => schema.name === 'scheduling');

  invariant(remindersSchema !== undefined && schedulingSchema !== undefined, 'both owners migrate');

  const remindersOwner = buildOwner<TablesOf<typeof reminding.feature.projections>>(
    remindersSchema.name,
    remindersSchema.migrations,
  );

  const schedulingOwner = buildOwner<TablesOf<typeof timing.feature.projections>>(
    schedulingSchema.name,
    schedulingSchema.migrations,
  );

  const ids = createTestIDs();
  const rootKey = ids.bytes(32);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [
      buildOwnedProjections(remindersOwner, reminding.feature.projections),
      buildOwnedProjections(schedulingOwner, timing.feature.projections),
    ],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    actors: {
      ownerID: ids.uuid(),
      assistantID: ids.uuid(),
      systemID: 'system/history',
    },
  };

  return {
    ids,
    target,
    importRecords: (records: readonly ImportRecord[]) =>
      store.withWriteTransaction((tx) => importEvents(tx, log, records)),
    syncProjections: () => store.withWriteTransaction((tx) => log.syncProjections(tx)),
    erase: (subject: SubjectRef) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { subject }, { actorID: target.actors.ownerID, atMs: 0 }),
      ),
    readEvents: () => store.withReadTransaction((tx) => log.read(tx, { limit: 1000 })),
    resolveShortID: (shortID: string) =>
      store.withReadTransaction((tx) => log.resolveShortID(tx, shortID)),
    readTimerRows: () =>
      store.withReadTransaction((tx) =>
        schedulingOwner
          .toTables(tx)
          .selectFrom('scheduling_timers')
          .select(['topic', 'due_at_ms', 'next_try_at_ms', 'state'])
          .orderBy('due_at_ms')
          .execute(),
      ),
    readReminderRows: () =>
      store.withReadTransaction((tx) =>
        remindersOwner
          .toTables(tx)
          .selectFrom('reminders_items')
          .select(['reminder_id', 'owner_id', 'due_at_ms', 'state'])
          .orderBy('reminder_id')
          .execute(),
      ),
  };
}
