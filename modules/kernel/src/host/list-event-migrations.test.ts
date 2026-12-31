import { expect, test } from 'bun:test';
import { buildOwnedProjections, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { AppendDraft } from '@heynixie/events';
import {
  readSealedPayload,
  seedDamagedClear,
  seedDamagedPayload,
} from '@heynixie/events/test-utils';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import type { EventMigration } from '../core-tier/types.ts';
import { buildTestPlot } from '../test-utils/build-test-plot.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { startInstalledHost } from '../test-utils/start-installed-host.ts';
import { buildFeatureOwners } from './list-owner-schemas.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  // Starts a release whose plot has these event migrations, or that leaves the plot out, and stops it.
  // The next start needs the store open.
  const startOn = async (
    on: Store,
    migrations: readonly EventMigration[] | null,
    isNew = false,
  ) => {
    const features = migrations === null ? [] : [buildTestPlot(migrations)];

    const started = await startInstalledHost(
      { ...on, close: () => Promise.resolve() },
      { ...opening, features, isNew },
    );

    if (started.kind === 'refused') {
      return started;
    }

    await started.host.stop({ graceMs: 0 });

    return { kind: started.kind };
  };

  const installed = await startOn(store, [], true);

  invariant(installed.kind === 'started', () => JSON.stringify(installed));

  const plot = buildTestPlot();
  const owner = buildFeatureOwners([plot]).get(plot.name);

  invariant(owner !== undefined, 'the plot has an owner');

  const log = openEventLog({
    keyRing: opening.keyRing,
    ids: opening.ids,
    projections: [buildOwnedProjections(owner, plot.projections)],
    inMemory: [],
  });

  const readEvents = (on: Store) =>
    on.withReadTransaction(async (tx) => {
      const envelopes = await log.read(tx, { limit: 1000 });

      const payloads = await log.readPayloads(
        tx,
        envelopes.map((envelope) => envelope.eventID),
      );

      return envelopes
        .filter((envelope) => envelope.kind.startsWith('plot.'))
        .map((envelope) => ({ envelope, payload: payloads.get(envelope.eventID) }));
    });

  return {
    store,
    log,
    attempt: (migrations: readonly EventMigration[] | null) => startOn(store, migrations),

    // Fails the test when the start refuses.
    start: async (migrations: readonly EventMigration[], on: Store = store) => {
      const started = await startOn(on, migrations);

      invariant(started.kind === 'started', () => JSON.stringify(started));
    },

    plant: (
      eventID: string,
      payload: AppendDraft['payload'],
      more: Pick<AppendDraft, 'attachments'> & { readonly kind?: string } = {},
    ) =>
      store.withWriteTransaction((tx) =>
        log.append(tx, {
          kind: 'plot.planted',
          eventID,
          atMs: 5,
          actorID: 'owner',
          subject: { type: 'plot.bed', id: `bed-of-${eventID}` },
          clear: { spot: 'north' },
          payload,
          ...more,
        }),
      ),
    forget: (eventID: string) =>
      store.withWriteTransaction((tx) => log.erase(tx, { eventID }, { actorID: 'owner', atMs: 9 })),
    readEvents: () => readEvents(store),
    readEventsOf: readEvents,
    readEntries: () =>
      store.withReadTransaction((tx) =>
        owner.toTables(tx).selectFrom('plot_entries').selectAll().execute(),
      ),
    rename: {
      name: 'rename-time-to-due-at',
      kinds: ['plot.planted'],
      up: (event) => ({
        clear: { bed: event.clear['spot'] ?? null },
        payload: event.payload && { dueAt: event.payload['time'] ?? null },
      }),
    } satisfies EventMigration,
  };
}

test('it rewrites an old event to the new shape at start, and changes nothing else of it', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  const [before] = await ctx.readEvents();

  invariant(before !== undefined, 'the log holds the event');

  await ctx.start([ctx.rename]);

  const after = await ctx.readEvents();

  expect(after).toStrictEqual([
    {
      envelope: { ...before.envelope, clear: { bed: 'north' } },
      payload: { kind: 'present', payload: { dueAt: 7 } },
    },
  ]);
});

test('it rewrites nothing at a second start', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  const event = { kind: 'plot.planted', subjectID: 'bed-of-fig' };

  await ctx.start([ctx.rename]);

  const sealed = await readSealedPayload(ctx.store, event);

  await ctx.start([ctx.rename]);

  const again = await readSealedPayload(ctx.store, event);

  // Each seal draws a fresh IV, so a second rewrite would change the bytes.
  expect(again).toStrictEqual(sealed);
});

test('it migrates every event of a log longer than one page', async () => {
  const ctx = await setupTest();

  for (let index = 0; index < 201; index += 1) {
    await ctx.plant(`seed-${String(index)}`, { time: index });
  }

  await ctx.start([ctx.rename]);

  const events = await ctx.readEvents();

  expect(events.map((event) => event.payload)).toStrictEqual(
    Array.from({ length: 201 }, (_, index) => ({ kind: 'present', payload: { dueAt: index } })),
  );
});

test('it migrates the clear fields of an erased event, which stays erased', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.forget('fig');

  const [before] = await ctx.readEvents();

  invariant(before !== undefined, 'the log holds the event');

  await ctx.start([ctx.rename]);

  const erased = { kind: 'erased', erasedAtMs: 9, why: 'forget' } as const;

  const after = await ctx.readEvents();

  expect(after).toStrictEqual([
    {
      envelope: { ...before.envelope, clear: { bed: 'north' }, payload: erased },
      payload: erased,
    },
  ]);
});

test('it leaves an erased event whose clear fields are lost as it was', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  await seedDamagedClear(ctx.store, 'fig');

  await ctx.forget('fig');

  const before = await ctx.readEvents();

  await ctx.start([ctx.rename]);

  const after = await ctx.readEvents();

  expect(after).toStrictEqual(before);
});

test('it opens the attachment of a migrated event', async () => {
  const ctx = await setupTest();

  const bytes = new Uint8Array([4, 5, 6]);

  await ctx.plant('fig', { time: 7 }, { attachments: [{ attachmentID: 'photo', bytes }] });
  await ctx.start([ctx.rename]);

  const photo = await ctx.store.withReadTransaction((tx) => ctx.log.readAttachment(tx, 'photo'));

  expect(photo).toStrictEqual({ kind: 'present', bytes });
});

test('it leaves nothing readable when an event is forgotten after its migration', async () => {
  const ctx = await setupTest();

  const attachments = [{ attachmentID: 'photo', bytes: new Uint8Array([4, 5, 6]) }];

  await ctx.plant('fig', { time: 7 }, { attachments });
  await ctx.start([ctx.rename]);
  await ctx.forget('fig');

  const left = await ctx.store.withReadTransaction(async (tx) => ({
    payload: await ctx.log.readPayload(tx, 'fig'),
    photo: await ctx.log.readAttachment(tx, 'photo'),
  }));

  expect({ ...left, entries: await ctx.readEntries() }).toStrictEqual({
    payload: { kind: 'erased', erasedAtMs: 9, why: 'forget' },
    photo: { kind: 'missing' },
    entries: [],
  });
});

test('it rebuilds a projection that lists a migrated kind, at the version it had', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.start([ctx.rename]);

  const entries = await ctx.readEntries();

  expect(entries).toStrictEqual([{ event_id: 'fig', words: '{"dueAt":7}' }]);
});

test('it leaves the events of a feature that is left out, and migrates them when it returns', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  const without = await ctx.attempt(null);
  const [left] = await ctx.readEvents();

  await ctx.start([ctx.rename]);

  const [returned] = await ctx.readEvents();

  expect([without.kind, left?.payload, returned?.payload]).toStrictEqual([
    'started',
    { kind: 'present', payload: { time: 7 } },
    { kind: 'present', payload: { dueAt: 7 } },
  ]);
});

test('it refuses a start whose up throws part way, names the event, and leaves every event as it was', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.plant('pear', { time: 8 });

  const before = await ctx.readEvents();

  const refused = await ctx.attempt([
    ctx.rename,
    {
      name: 'split-due-at',
      kinds: ['plot.planted'],
      up: (event) => {
        if (event.payload?.['dueAt'] === 8) {
          throw new Error(`no split of ${JSON.stringify(event.payload)}`);
        }

        return event;
      },
    },
  ]);

  // The refusal rolled back the record of the first migration too, so this start runs it.
  const events = await ctx.readEvents();
  const started = await ctx.attempt([ctx.rename]);

  expect({ refused, events, started }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'migrate',
      detail:
        'the event migration plot.split-due-at stopped at event pear: its up threw. Every event is as it was',
    },
    events: before,
    started: { kind: 'started' },
  });
});

test.each([
  {
    gives: 'null for a present event',
    next: { clear: {}, payload: null },
    why: 'its up must return a JSON object as the payload, or null for an erased event',
  },
  {
    gives: 'a payload that is no JSON',
    next: { clear: {}, payload: { dueAt: undefined } },
    why: 'its up must return a JSON object as the payload, or null for an erased event',
  },
  {
    gives: 'a clear that is no JSON object',
    next: { clear: [], payload: {} },
    why: 'its up returned a clear that is no JSON object',
  },
])('it refuses a start whose up gives $gives', async (row) => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  const refused = await ctx.attempt([
    { name: 'spoil', kinds: ['plot.planted'], up: () => row.next },
  ]);

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail: `the event migration plot.spoil stopped at event fig: ${row.why}. Every event is as it was`,
  });
});

test('it refuses a start whose up gives an erased event words', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.forget('fig');

  const refused = await ctx.attempt([
    {
      name: 'invent',
      kinds: ['plot.planted'],
      up: (event) => ({ ...event, payload: { dueAt: 7 } }),
    },
  ]);

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail:
      'the event migration plot.invent stopped at event fig: its up must return a JSON object as the payload, or null for an erased event. Every event is as it was',
  });
});

test('it refuses a start on an event that does not open, and names it', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  await seedDamagedPayload(ctx.store, 'fig');

  const refused = await ctx.attempt([ctx.rename]);

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'migrate',
    detail:
      'the event migration plot.rename-time-to-due-at stopped at event fig: nixie could not open it. Every event is as it was',
  });
});

test('it refuses a start whose rebuild fails after a migration, without the words of the event', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });

  const before = await ctx.readEvents();

  const refused = await ctx.attempt([
    {
      name: 'spread-blight',
      kinds: ['plot.planted'],
      up: (event) => ({ ...event, payload: { note: 'blight' } }),
    },
  ]);

  expect({ refused, events: await ctx.readEvents() }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'projection',
      detail:
        "plot.entries can't read event fig after the event migrations plot.spread-blight. Every event is as it was",
    },
    events: before,
  });
});

test('it refuses a start whose rebuild meets a damaged event of another kind, and skips none', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.plant('rain', { litres: 3 }, { kind: 'plot.watered' });

  await seedDamagedPayload(ctx.store, 'rain');

  const refused = await ctx.attempt([ctx.rename]);

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'projection',
    detail: expect.stringContaining('event rain after the event migrations'),
  });
});

test('it refuses a store that holds an event migration this older release does not know', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.start([ctx.rename]);

  const refused = await ctx.attempt([]);

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'newer-store',
    detail:
      'a newer release wrote this store: it holds 1 event migrations of plot, and this release has 0',
  });
});

test('it runs the migrations that a restored older backup lacks, in list order', async () => {
  const ctx = await setupTest();

  await ctx.plant('fig', { time: 7 });
  await ctx.start([ctx.rename]);

  const backup = await createTestStore([], { bytes: ctx.store.readBytes() });

  const nest = {
    name: 'nest-due-at',
    kinds: ['plot.planted'],
    up: (event) => ({ ...event, payload: event.payload && { due: event.payload } }),
  } satisfies EventMigration;

  const wrap = {
    name: 'wrap-due',
    kinds: ['plot.planted'],
    up: (event) => ({ ...event, payload: event.payload && { plan: event.payload } }),
  } satisfies EventMigration;

  await ctx.start([ctx.rename, nest, wrap], backup);

  const [event] = await ctx.readEventsOf(backup);

  expect(event?.payload).toStrictEqual({
    kind: 'present',
    payload: { plan: { due: { dueAt: 7 } } },
  });
});
