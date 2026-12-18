import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActivityRequest, Actor, Ruling } from '../types.ts';

async function setupTest() {
  const CHANGES = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const PICKED = z.object({ plantID: z.string() });
  const NAMED = z.object({ name: z.string() });
  const user: Actor = { id: 'user', label: 'User' };
  const guest: Actor = { id: 'guest', label: 'Guest' };

  const kit = defineFeature<{ garden_plants: { plant_id: string; event_id: string } }>()({
    name: 'garden',
    subjects: { plant: { shortIDPrefix: 'p' } },
    migrations: [
      {
        name: 'create-plants',
        up: async (db) => {
          await sql`CREATE TABLE garden_plants (plant_id TEXT PRIMARY KEY, event_id TEXT NOT NULL) STRICT`.execute(
            db,
          );
        },
      },
    ],
  });

  const plant = kit.operation({
    description: 'Plants something.',
    input: NAMED,
    output: z.string(),
    impact: () => CHANGES,
    describe: (input) => ({ sentence: `Plant ${input.name}`, fields: [] }),
    apply: async (tx, input) => {
      const subject = tx.newSubject('garden.plant');

      await tx.append({ kind: 'garden.planted', subject, payload: { name: input.name } });

      return done(subject.id);
    },
  });

  // Its account names the plant, which only the store knows.
  const water = kit.operation({
    description: 'Waters a plant.',
    input: PICKED,
    output: z.null(),
    impact: () => CHANGES,
    describe: async (input, tx) => {
      const row = await tx.db
        .selectFrom('garden_plants')
        .select('event_id')
        .where('plant_id', '=', input.plantID)
        .executeTakeFirstOrThrow();

      const opened = await tx.readPayload(row.event_id);

      const name = opened.kind === 'present' ? z.string().parse(opened.payload['name']) : '';

      return { sentence: `Water ${name}`, fields: [] };
    },
    apply: () => done(null),
  });

  const forget = kit.operation({
    description: 'Forgets a plant.',
    input: PICKED,
    output: z.null(),
    impact: () => CHANGES,
    describe: () => ({ sentence: 'Forget a plant', fields: [] }),
    apply: async (tx, input) => {
      await tx.forget({ type: 'garden.plant', id: input.plantID });

      return done(null);
    },
  });

  const whisper = kit.operation({
    description: 'Keeps something private.',
    input: NAMED,
    output: z.null(),
    impact: () => CHANGES,
    isPrivate: () => true,
    describe: (input) => ({ sentence: `Whisper ${input.name}`, fields: [] }),
    apply: () => done(null),
  });

  const unlock = kit.operation({
    description: 'Opens the shed.',
    input: z.object({ code: z.string() }),
    output: z.null(),
    secret: { input: ['code'] },
    impact: () => CHANGES,
    describe: (input) => ({ sentence: `Open the shed with ${input.code}`, fields: [] }),
    apply: () => done(null),
  });

  const garden = kit.feature({
    operations: {
      'garden.plant': plant,
      'garden.water': water,
      'garden.forget': forget,
      'garden.whisper': whisper,
      'garden.unlock': unlock,
    },
    projections: [
      kit.projection({
        name: 'plants',
        version: '1',
        kinds: ['garden.planted'],
        reset: async (db) => {
          await db.deleteFrom('garden_plants').execute();
        },
        apply: async (db, event) => {
          await db
            .insertInto('garden_plants')
            .values({ plant_id: event.subject.id, event_id: event.eventID })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  const rulings = new Map<string, Ruling['kind']>();

  const host = await startTestHost({
    features: [garden],
    actors: [user, guest],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: rulings.get(input.operation) ?? 'allow',
        reason: { text: 'the rules say so', credits: [] },
      }),
    startMs: 1000,
  });

  const readAccounts = async (request: ActivityRequest = {}, actor = user) => {
    const page = await host.host
      .capability(actor, ['kernel.activity'], { inspection: true })
      .act('kernel.activity', request);

    return page.kind === 'done'
      ? page.value.records.map((record) => record.account?.sentence ?? null)
      : [];
  };

  return {
    clock: host.clock,
    rulings,
    readAccounts,
    plant: async (name: string, cause: readonly SubjectRef[] = []) => {
      const planted = await host.capability(undefined, { cause }).act('garden.plant', { name });

      return planted.kind === 'done' ? planted.value : '';
    },
    act: host.capability(),
  };
}

test('it tells of an action in the words its feature drew when it ran', async () => {
  const ctx = await setupTest();
  const plantID = await ctx.plant('the beans');

  await ctx.act.act('garden.water', { plantID });

  const read = await ctx.readAccounts();

  expect(read).toStrictEqual(['Plant the beans', 'Water the beans']);
});

test('it erases the accounts of the actions that made or named a thing once it is forgotten', async () => {
  const ctx = await setupTest();
  const plantID = await ctx.plant('the beans');

  await ctx.act.act('garden.water', { plantID });
  await ctx.act.act('garden.forget', { plantID });

  const accounts = await ctx.readAccounts();

  expect(accounts).toStrictEqual([null, null, 'Forget a plant']);
});

test('it tells what a refused action would have done', async () => {
  const ctx = await setupTest();

  ctx.rulings.set('garden.plant', 'deny');

  await ctx.plant('the ivy');

  const read = await ctx.readAccounts();

  expect(read).toStrictEqual(['Plant the ivy']);
});

test('it keeps no account of an action that takes a secret', async () => {
  const ctx = await setupTest();

  await ctx.act.act('garden.unlock', { code: 'turnip-4' });

  const read = await ctx.readAccounts();

  expect(read).toStrictEqual([null]);
});

test('it shows a private account only to the actor who acted', async () => {
  const ctx = await setupTest();

  await ctx.act.act('garden.whisper', { name: 'the surprise' });

  const guest: Actor = { id: 'guest', label: 'Guest' };

  expect([await ctx.readAccounts(), await ctx.readAccounts({}, guest)]).toStrictEqual([
    ['Whisper the surprise'],
    [null],
  ]);
});

test('it lists the actions of one stretch of time', async () => {
  const ctx = await setupTest();

  await ctx.plant('the beans');

  ctx.clock.advance(1000);

  await ctx.plant('the peas');

  ctx.clock.advance(1000);

  await ctx.plant('the kale');

  const read = await ctx.readAccounts({ fromMs: 2000, toMs: 3000 });

  expect(read).toStrictEqual(['Plant the peas']);
});

test('it lists what was done for one thing, and the action that made it', async () => {
  const ctx = await setupTest();
  const plantID = await ctx.plant('the beans');

  await ctx.plant('a stake', [{ type: 'garden.plant', id: plantID }]);
  await ctx.plant('the kale');

  const accounts = await ctx.readAccounts({ about: { type: 'garden.plant', id: plantID } });

  expect(accounts).toStrictEqual(['Plant the beans', 'Plant a stake']);
});

test('it names what each record came from, so a forget can follow a copy of the words', async () => {
  const ctx = await setupTest();
  const plantID = await ctx.plant('the beans');
  const page = await ctx.act.act('kernel.activity', {});

  expect(page.kind === 'done' && page.sources).toContainEqual({
    type: 'garden.plant',
    id: plantID,
  });
});
