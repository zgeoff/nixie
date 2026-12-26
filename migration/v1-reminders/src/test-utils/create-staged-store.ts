import type { Projection, SubjectRef } from '@heynixie/events';
import { buildOwnedProjections, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { importEvents } from '@heynixie/events/import';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { createReminders } from '@heynixie/reminders';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { timers } from '@heynixie/timers';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createNoFiles } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';

type TablesOf<Projections> = Projections extends readonly Projection<infer Tables>[]
  ? Tables
  : never;

interface TimerTables {
  readonly timers_timers: {
    readonly topic: string;
    readonly due_at_ms: number;
    readonly next_try_at_ms: number;
    readonly state: string;
  };
}

// A real store and event log with the reminders and timers tables and projections, behind the
// staged surface an importer gets. An import folds each event into these projections, and
// syncProjections replays the log into them again, as a start does after a projection changes.
export async function createStagedStore() {
  const timerOwner = timers.create().owner;

  invariant(timerOwner !== undefined, 'the timers service owns its tables');

  const reminding = createReminders({
    threadID: 'conversation',
    readZone: () => Promise.resolve('UTC'),
    minGapMinutes: 15,
  });

  const schemas = listOwnerSchemas([reminding.feature, timerOwner]);

  const store = await createTestStore(schemas);

  const remindersSchema = schemas.find((schema) => schema.name === 'reminders');
  const timersSchema = schemas.find((schema) => schema.name === 'timers');

  invariant(remindersSchema !== undefined && timersSchema !== undefined, 'both owners migrate');

  const remindersOwner = buildOwner<TablesOf<typeof reminding.feature.projections>>(
    remindersSchema.name,
    remindersSchema.migrations,
  );

  const timersOwner = buildOwner<TimerTables>(timersSchema.name, timersSchema.migrations);
  const ids = createTestIDs();
  const rootKey = ids.bytes(32);

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [
      buildOwnedProjections(remindersOwner, reminding.feature.projections),
      buildOwnedProjections(timersOwner, timerOwner.projections),
    ],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    fingerprint: () => '',
    files: createNoFiles(),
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
        timersOwner
          .toTables(tx)
          .selectFrom('timers_timers')
          .select(['topic', 'due_at_ms', 'next_try_at_ms', 'state'])
          .orderBy('due_at_ms')
          .execute(),
      ),
    readReminderRows: () =>
      store.withReadTransaction((tx) =>
        remindersOwner
          .toTables(tx)
          .selectFrom('reminders_items')
          .select(['reminder_id', 'repeats', 'state', 'recent_ms'])
          .orderBy('reminder_id')
          .execute(),
      ),
  };
}
