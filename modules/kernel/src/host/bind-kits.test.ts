import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { EventEnvelope } from '../core-tier/types.ts';
import { declined } from '../feature-kit/declined.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Feature } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string };
}

interface ShedTables {
  readonly shed_logs: { log_id: string; outcome: string };
}

interface BedRefs {
  readonly bedID: string;
  readonly eventID: string;
}

async function setupTest() {
  const gardenKit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('bed_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const plantBed = gardenKit.port(async (tx, mode: 'plant' | 'throw' | 'decline') => {
    await tx.append({ kind: 'garden.bed-planted', subject: tx.newSubject('garden.bed') });

    if (mode === 'throw') {
      throw new Error('the trowel broke');
    }

    if (mode === 'decline') {
      return declined('no room');
    }

    return 'planted';
  });

  const plantForEventID = gardenKit.port(async (tx) => {
    const planted = await tx.append({
      kind: 'garden.bed-planted',
      subject: tx.newSubject('garden.bed'),
      copies: [],
      payload: { soil: 'loam' },
    });

    return planted.eventID;
  });

  const plantForRefs = gardenKit.port(async (tx) => {
    const bed = tx.newSubject('garden.bed');

    const planted = await tx.append({
      kind: 'garden.bed-planted',
      subject: bed,
      copies: [],
      payload: { soil: 'loam' },
    });

    return { bedID: bed.id, eventID: planted.eventID };
  });

  const forgetThenDecline = gardenKit.port(async (tx, bedID: string, eventID: string) => {
    await tx.forget({ type: 'garden.bed', id: bedID });

    const opened = await tx.readPayload(eventID);

    return declined(opened.kind);
  });

  const plantThenDecline = gardenKit.port(async (tx) => {
    const planted = await tx.append({
      kind: 'garden.bed-planted',
      subject: tx.newSubject('garden.bed'),
      copies: [],
      payload: { soil: 'clay' },
    });

    const opened = await tx.readPayload(planted.eventID);

    return declined({ eventID: planted.eventID, opened: opened.kind });
  });

  const readSoil = gardenKit.readPort(async (tx, eventID: string) => {
    const opened = await tx.readPayload(eventID);

    return opened.kind;
  });

  const readQueryOnly = gardenKit.readPort(async (tx) => {
    const row = await tx.db
      .selectNoFrom(sql`(select query_only from pragma_query_only())`.as('queryOnly'))
      .executeTakeFirstOrThrow();

    return z.number().parse(row.queryOnly);
  });

  const countBeds = gardenKit.readPort(async (tx) => {
    const beds = await tx.db.selectFrom('garden_beds').selectAll().execute();

    return beds.length;
  });

  const readBedShortID = gardenKit.policyPort((tx, bedID: string) =>
    tx.readShortID({ type: 'garden.bed', id: bedID }),
  );

  const garden = gardenKit.feature({
    operations: {},
    projections: [
      gardenKit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.bed-planted'],
        reset: async (db) => {
          await db.deleteFrom('garden_beds').execute();
        },
        apply: async (db, event) => {
          await db.insertInto('garden_beds').values({ bed_id: event.subject.id }).execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  const shedKit = defineFeature<ShedTables>()({
    name: 'shed',
    subjects: { log: { shortIDPrefix: 'log', forget: 'plain' } },
    migrations: [
      {
        name: 'create-logs',
        up: (db) =>
          db.schema
            .createTable('shed_logs')
            .addColumn('log_id', 'text', (column) => column.primaryKey())
            .addColumn('outcome', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const tend = shedKit.operation({
    description: 'Plants a bed through the garden, and logs it.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Tend the garden.', fields: [] }),
    apply: async (tx) => {
      await plantBed(tx.wired, 'plant');

      await tx.append({
        kind: 'shed.logged',
        subject: tx.newSubject('shed.log'),
        copies: [],
        payload: { outcome: 'tended' },
      });

      return done(null);
    },
  });

  const survey = shedKit.operation({
    description: 'Reads the soil of a planted bed through the garden.',
    input: z.object({ eventID: z.string() }),
    output: z.string(),
    impact: () => ({ ...changes, changesData: false }),
    describe: () => ({ sentence: 'Survey a bed.', fields: [] }),
    apply: async (tx, input) => {
      const soil = await readSoil(tx.wired, input.eventID);

      return done(soil);
    },
  });

  const tryPlant = shedKit.operation({
    description: 'Asks the garden to plant a bed, and reports how it went.',
    input: z.object({ mode: z.enum(['throw', 'decline']) }),
    output: z.string(),
    impact: () => changes,
    describe: () => ({ sentence: 'Try to plant a bed.', fields: [] }),
    apply: async (tx, input) => {
      const outcome = await plantBed(tx.wired, input.mode).catch(String);

      return done(outcome);
    },
  });

  const shed = shedKit.feature({
    operations: { 'shed.tend': tend, 'shed.survey': survey, 'shed.try': tryPlant },
    projections: [
      shedKit.projection({
        name: 'logs',
        version: 1,
        kinds: ['shed.logged'],
        reset: async (db) => {
          await db.deleteFrom('shed_logs').execute();
        },
        apply: async (db, event) => {
          const outcome = z.object({ outcome: z.string() }).parse(event.data).outcome;

          await db.insertInto('shed_logs').values({ log_id: event.subject.id, outcome }).execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('shed_logs').where('log_id', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  const testHost = await startTestHost({ features: [garden, shed] });

  const orchard = defineFeature<Record<string, never>>()({
    name: 'orchard',
    subjects: {},
    migrations: [],
  }).feature({ operations: {} });

  const owner = testHost.capability();

  return {
    garden,
    orchard,
    tend: () => owner.actByName('shed.tend', {}),
    survey: (eventID: string) => owner.actByName('shed.survey', { eventID }),
    tryPlant: (mode: 'throw' | 'decline') => owner.actByName('shed.try', { mode }),
    plantForEventID: () => testHost.host.writePorts((wired) => plantForEventID(wired)),
    plantForRefs: () => testHost.host.writePorts((wired) => plantForRefs(wired)),
    forgetInDeclinedPort: (refs: BedRefs) =>
      testHost.write(shed, async (tx) => {
        const inside = await forgetThenDecline(tx.wired, refs.bedID, refs.eventID);
        const after = await readSoil(tx.wired, refs.eventID);

        return { inside, after };
      }),
    plantInDeclinedPort: () =>
      testHost.write(shed, async (tx) => {
        const inside = await plantThenDecline(tx.wired);
        const after = await readSoil(tx.wired, inside.eventID).catch(String);

        return { inside, after };
      }),
    readSoilFromHost: (eventID: string) =>
      testHost.host.readPorts((wired) => readSoil(wired, eventID)),
    readEnvelopes: async (kinds: readonly string[]) => {
      const controller = new AbortController();

      const found: EventEnvelope[] = [];

      for await (const event of testHost
        .capability(undefined, { inspection: true })
        .follow(0, controller.signal)) {
        if (kinds.includes(event.kind)) {
          found.push(event);
        }

        if (found.length === kinds.length) {
          controller.abort();
        }
      }

      return found;
    },
    start: (features: readonly Feature[]) => startTestHost({ features }),
    plantFromHost: (mode: 'plant' | 'throw' | 'decline') =>
      testHost.host.writePorts((wired) => plantBed(wired, mode)),
    plant: (mode: 'plant' | 'throw' | 'decline') =>
      testHost.write(shed, async (tx) => {
        const outcome = await plantBed(tx.wired, mode).catch(String);

        await tx.append({
          kind: 'shed.logged',
          subject: tx.newSubject('shed.log'),
          copies: [],
          payload: { outcome },
        });

        return outcome;
      }),
    countFromShed: () => testHost.read(shed, (tx) => countBeds(tx.wired)),
    readBedShortID: (bedID: string) =>
      testHost.host.readPorts((wired) => readBedShortID(wired, bedID)),
    countFromHost: () => testHost.host.readPorts((wired) => countBeds(wired)),
    readQueryOnly: () => testHost.host.readPorts((wired) => readQueryOnly(wired)),
    readState: async () => {
      const beds = await testHost.read(garden, (tx) =>
        tx.db.selectFrom('garden_beds').selectAll().execute(),
      );

      const logs = await testHost.read(shed, (tx) =>
        tx.db.selectFrom('shed_logs').select('outcome').execute(),
      );

      return { beds: beds.length, logs: logs.map((log) => log.outcome) };
    },
  };
}

test('#port commits its writes with the caller when it answers', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.plant('plant');
  const state = await ctx.readState();

  expect({ outcome, state }).toStrictEqual({
    outcome: 'planted',
    state: { beds: 1, logs: ['planted'] },
  });
});

test('#port rolls back its own writes when it throws, and the caller still commits its own', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.plant('throw');
  const state = await ctx.readState();

  expect({ outcome, state }).toStrictEqual({
    outcome: 'Error: the trowel broke',
    state: { beds: 0, logs: ['Error: the trowel broke'] },
  });
});

test('#port rolls back its own writes when it declines, and returns the declined value', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.plant('decline');
  const state = await ctx.readState();

  expect({ outcome, state }).toStrictEqual({
    outcome: 'no room',
    state: { beds: 0, logs: ['no room'] },
  });
});

test.each([
  { mode: 'throw', outcome: 'Error: the trowel broke' },
  { mode: 'decline', outcome: 'no room' },
] as const)(
  "#port leaves the subjects it wrote out of the action's sources when it rolls back after a $mode",
  async (row) => {
    const ctx = await setupTest();
    const result = await ctx.tryPlant(row.mode);

    expect(result).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: row.outcome,
      sources: [],
      changed: row.mode,
    });
  },
);

test('#writePorts commits the writes of a port outside any action', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.plantFromHost('plant');
  const state = await ctx.readState();

  expect({ outcome, state }).toStrictEqual({ outcome: 'planted', state: { beds: 1, logs: [] } });
});

test('#readPort reads in the read transaction of the caller that passed its handle', async () => {
  const ctx = await setupTest();

  await ctx.plantFromHost('plant');

  const count = await ctx.countFromShed();

  expect(count).toBe(1);
});

test('#readPorts runs its ports in a read transaction, which the store keeps from writing', async () => {
  const ctx = await setupTest();
  const queryOnly = await ctx.readQueryOnly();

  expect(queryOnly).toBe(1);
});

test('#readPorts runs a read port outside any action and returns what it read', async () => {
  const ctx = await setupTest();

  await ctx.plantFromHost('plant');

  const count = await ctx.countFromHost();

  expect(count).toBe(1);
});

test('#bindKits releases the kits it bound when a later one is installed in another host, so they bind again', async () => {
  const ctx = await setupTest();

  await Promise.allSettled([ctx.start([ctx.orchard, ctx.garden])]);

  await expect(ctx.start([ctx.orchard])).toResolve();
});

test('#port adds what it appends inside an action to the sources of the action', async () => {
  const ctx = await setupTest();
  const result = await ctx.tend();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [
      { type: 'garden.bed', id: expect.any(String) },
      { type: 'shed.log', id: expect.any(String) },
    ],
    changed: '',
  });
});

test('#readPort adds the subject whose payload it opens inside an action to the sources of the action', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.plantForEventID();
  const result = await ctx.survey(eventID);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 'present',
    sources: [{ type: 'garden.bed', id: expect.any(String) }],
  });
});

test('#port stamps what it appends inside an action with the actor and time of the action', async () => {
  const ctx = await setupTest();

  await ctx.tend();

  const [planted, logged] = await ctx.readEnvelopes(['garden.bed-planted', 'shed.logged']);

  expect(planted).toMatchObject({ actorID: 'owner', atMs: logged?.atMs });
});

test('#port reads an event as present again, in the caller and later, after a port that forgot it declines', async () => {
  const ctx = await setupTest();
  const refs = await ctx.plantForRefs();
  const inCaller = await ctx.forgetInDeclinedPort(refs);
  const later = await ctx.readSoilFromHost(refs.eventID);

  expect({ inCaller, later }).toStrictEqual({
    inCaller: { inside: 'erased', after: 'present' },
    later: 'present',
  });
});

test('#port refuses a read of an event whose append the port rolled back by declining, in the caller and later', async () => {
  const ctx = await setupTest();
  const declinedRun = await ctx.plantInDeclinedPort();

  const refusal = `garden read the event ${declinedRun.inside.eventID}, which the log does not hold`;

  expect(declinedRun).toStrictEqual({
    inside: { eventID: expect.any(String), opened: 'present' },
    after: `Error: ${refusal}`,
  });

  await expect(ctx.readSoilFromHost(declinedRun.inside.eventID)).rejects.toThrow(refusal);
});

test('#policyPort reads the short ID of a thing', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantForRefs();
  const shortID = await ctx.readBedShortID(planted.bedID);

  expect(shortID).toMatch(/^bed_[a-z0-9]+$/u);
});
