import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestGarden } from '../kernel-ops/test-utils/build-test-garden.ts';
import type { Host, LateNotice, OperationMap, WiredTx } from '../types.ts';
import { buildTestService } from './build-test-service.ts';
import { createTestIDs } from './create-test-ids.ts';
import { startTestHost } from './start-test-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; watered_at_ms: number | null };
  readonly garden_notes: { note_id: string; text: string };
}

async function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      note: { shortIDPrefix: 'nte', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .addColumn('watered_at_ms', 'integer')
            .execute(),
      },
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('garden_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .addColumn('text', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-planted', 'garden.bed-watered'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      if (event.kind === 'garden.bed-planted') {
        await db
          .insertInto('garden_beds')
          .values({ bed_id: event.subject.id, watered_at_ms: null })
          .execute();

        return;
      }

      const atMs = z.object({ atMs: z.number() }).parse(event.data).atMs;

      await db
        .updateTable('garden_beds')
        .set({ watered_at_ms: atMs })
        .where('bed_id', '=', event.subject.id)
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
    },
  });

  const rounds: number[] = [];

  const water = kit.worker({
    name: 'water',
    everyMs: 1000,
    work: async (context) => {
      rounds.push(context.atMs);

      const dry = await context.read((tx) =>
        tx.db
          .selectFrom('garden_beds')
          .select('bed_id')
          .where('watered_at_ms', 'is', null)
          .execute(),
      );

      await context.write(async (tx) => {
        for (const bed of dry) {
          await tx.append({
            kind: 'garden.bed-watered',
            subject: { type: 'garden.bed', id: bed.bed_id },

            payload: { atMs: context.atMs },
          });
        }
      });

      return { nextAtMs: context.atMs + 500 };
    },
  });

  const notes = kit.projection({
    name: 'notes',
    version: 1,
    kinds: ['garden.noted'],
    reset: async (db) => {
      await db.deleteFrom('garden_notes').execute();
    },
    apply: async (db, event) => {
      const text = z.object({ text: z.string() }).parse(event.clear).text;

      await db.insertInto('garden_notes').values({ note_id: event.subject.id, text }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_notes').where('note_id', '=', event.subject.id).execute();
    },
  });

  const writeNote = kit.port(async (tx, text: string) => {
    await tx.append({
      kind: 'garden.noted',
      subject: tx.newSubject('garden.note'),
      clear: { text },
    });
  });

  const plant = kit.operation({
    description: 'Plants a bed.',
    input: z.object({}),
    output: z.object({ bedID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    apply: async (tx) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({ kind: 'garden.bed-planted', subject: bed });

      return done({ bedID: bed.id });
    },
  });

  const garden = kit.feature({
    operations: { 'garden.plant': plant },
    projections: [beds, notes],
    workers: [water],
  });

  const started: { host: Pick<Host<OperationMap>, 'shortIDs'> | null } = { host: null };

  // A receiver as a conversation would be: it names the planted bed by its short ID and writes a
  // note through a port, both inside the delivery's transaction.
  const outbox = async (wired: WiredTx, notice: LateNotice) => {
    invariant(started.host !== null, 'the host started before any notice');

    const bedID = z.object({ value: z.object({ bedID: z.string() }) }).parse(notice.result)
      .value.bedID;

    const shortID = await started.host.shortIDs.readShortID(
      { type: 'garden.bed', id: bedID },
      wired,
    );

    await writeNote(wired, `planted ${shortID ?? 'an unnamed bed'}`);

    return { kind: 'delivered' } as const;
  };

  const testHost = await startTestHost({
    features: [garden],
    startMs: 1000,
    outbox,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'garden.plant' && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ask before planting', credits: [] },
      }),
  });

  started.host = testHost.host;

  const capability = testHost.capability();

  return {
    ...testHost,
    rounds,
    askToPlant: () => capability.act('garden.plant', {}),
    approveOpen: async () => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one question waits, with a description');

      return capability.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    readNotes: () =>
      testHost.read(garden, async (tx) => {
        const rows = await tx.db.selectFrom('garden_notes').select('text').execute();

        return rows.map((row) => row.text);
      }),
    plantBed: () =>
      testHost.write(garden, async (tx) => {
        await tx.append({ kind: 'garden.bed-planted', subject: tx.newSubject('garden.bed') });
      }),
    readBeds: (host: typeof testHost) =>
      host.read(garden, (tx) => tx.db.selectFrom('garden_beds').select('watered_at_ms').execute()),
  };
}

test('#runWorker leaves work until asked and returns the next due time', async () => {
  const ctx = await setupTest();

  await ctx.plantBed();

  ctx.clock.advance(5000);

  await waitForQuiet();

  const before = [...ctx.rounds];

  const nextAtMs = await ctx.runWorker('garden.water');
  const beds = await ctx.readBeds(ctx);

  expect({ before, rounds: ctx.rounds, nextAtMs, beds }).toStrictEqual({
    before: [],
    rounds: [6000],
    nextAtMs: 6500,
    beds: [{ watered_at_ms: 6000 }],
  });
});

test('#runWorker refuses a worker name no feature declares', async () => {
  const ctx = await setupTest();

  const running = ctx.runWorker('garden.weed');

  await expect(running).rejects.toThrow('no worker is named garden.weed');
});

test('#readKindPayloads reads the payload of each event of one kind, in log order', async () => {
  const ctx = await setupTest();

  await ctx.plantBed();
  await ctx.plantBed();

  const payloads = await ctx.readKindPayloads('garden.bed-planted');

  expect(payloads).toStrictEqual([
    { kind: 'present', payload: {} },
    { kind: 'present', payload: {} },
  ]);
});

test('#restart starts a new host over the same store, keeping what the old one wrote', async () => {
  const ctx = await setupTest();

  await ctx.plantBed();

  const restarted = await ctx.restart();
  const beds = await ctx.readBeds(restarted);

  expect(beds).toStrictEqual([{ watered_at_ms: null }]);
});

test('#restart keeps its clock live until final test cleanup', async () => {
  const ctx = await setupTest();

  const caller = new AbortController();

  const wakes = { beforeRestart: false, afterRestart: false };

  onTestFinished(async () => {
    caller.abort();

    await waitForQuiet();

    expect(wakes.afterRestart).toBeFalse();
  });

  const recordWake = async (sleeping: Promise<void>, when: keyof typeof wakes) => {
    await sleeping;

    wakes[when] = true;
  };

  void recordWake(ctx.clock.sleep(100, caller.signal), 'beforeRestart');

  const restarted = await ctx.restart();

  restarted.clock.advance(100);

  await waitForQuiet();

  expect({ keptClock: restarted.clock === ctx.clock, woke: wakes.beforeRestart }).toStrictEqual({
    keptClock: true,
    woke: true,
  });

  void recordWake(restarted.clock.sleep(60_000, caller.signal), 'afterRestart');
});

test('#crash refuses a feature that is not defined again, and says to call defineFeature', async () => {
  const ctx = await setupTest();

  const crashing = ctx.crash();

  await expect(crashing).rejects.toThrow(
    'the garden feature belongs to a host that crashed; call defineFeature again for the next host, as a new process would',
  );
});

test('#crash refuses a service that is not built again', async () => {
  const tower = buildTestService({ key: 'tower' });

  const testHost = await startTestHost({ features: [], services: [tower.service] });

  const crashing = testHost.crash();

  await expect(crashing).rejects.toThrow(
    'the tower service belongs to a host that crashed; build it again',
  );
});

test('#crash refuses a host that has crashed', async () => {
  const testHost = await startTestHost({ features: [] });

  await testHost.crash();

  const crashing = testHost.crash();

  await expect(crashing).rejects.toThrow('this host has crashed');
});

test('#restart refuses a host that has crashed', async () => {
  const testHost = await startTestHost({ features: [] });

  await testHost.crash();

  const restarting = testHost.restart();

  await expect(restarting).rejects.toThrow('this host has crashed');
});

test('#writeRestored holds all of nixie as a store restored from a copy', async () => {
  const ctx = await setupTest();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

  const status = await ctx.capability().act('kernel.status', {});

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.restored',
          sinceMs: 1000,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
  });
});

test('#startTestHost hands a late notice to the outbox it is given, which reads a short ID and writes through a port', async () => {
  const ctx = await setupTest();

  await ctx.askToPlant();
  await ctx.approveOpen();
  await ctx.runWorker('kernel.due');

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([expect.stringMatching(/^planted bed_[0-9a-z]{4}$/u)]);
});

test('#startTestHost draws each ID from the source it is given, on the host and after a restart', async () => {
  const counted = createTestIDs();
  const sourceID = /^[0-9a-f]{8}-0000-4000-8000-000000000000$/u;
  let drawnCount = 0;

  const ids = {
    uuid: () => {
      drawnCount += 1;

      return `${drawnCount.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
    },
    bytes: counted.bytes,
  };

  const testHost = await startTestHost({ features: [buildTestGarden({ label: 'a bed' })], ids });
  const first = await testHost.capability().actByName('garden.plant', { name: 'north' });
  const restarted = await testHost.restart();
  const second = await restarted.capability().actByName('garden.plant', { name: 'south' });

  expect({ first, second }).toMatchObject({
    first: { kind: 'done', actionID: expect.stringMatching(sourceID) },
    second: { kind: 'done', actionID: expect.stringMatching(sourceID) },
  });
});

test.each(['crash', 'restart'] as const)(
  'it stops a host still starting after %s when the test ends',
  async (method) => {
    const gate = Promise.withResolvers<void>();
    const events: string[] = [];

    onTestFinished(() => {
      setImmediate(() => {
        events.push('ready');
        gate.resolve();
      });
    });

    const first = await startTestHost({
      features: [],
      services: [{ key: 'gate', start: () => ({}) }],
    });

    onTestFinished(() => {
      expect(events).toStrictEqual(['ready', 'stopped']);
    });

    void first[method](
      [],
      [
        {
          key: 'gate',
          start: () => ({
            ready: gate.promise,
            stop: () => {
              events.push('stopped');

              return Promise.resolve([]);
            },
          }),
        },
      ],
    );
  },
);
