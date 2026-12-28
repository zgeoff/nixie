import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { invalid } from '../authoring/invalid.ts';
import { refuse } from '../authoring/refuse.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult, PolicyInput } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { name: string; bed_id: string; event_id: string; is_full: number };
}

async function setupTest() {
  const asked: PolicyInput[] = [];

  // What happens while the rules decide on a sowing.
  const ruling: { during: () => Promise<void> } = { during: () => Promise.resolve() };
  const checks: { readonly bed: string; readonly actorID: string }[] = [];

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-beds',
        up: (db) =>
          db.schema
            .createTable('garden_beds')
            .addColumn('name', 'text', (column) => column.primaryKey())
            .addColumn('bed_id', 'text', (column) => column.notNull())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addColumn('is_full', 'integer', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: z.object({ name: z.string(), isFull: z.boolean() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Dig a bed', fields: [] }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'garden.bed-dug',
        subject: tx.newSubject('garden.bed'),
        clear: { name: input.name, isFull: input.isFull },
      });

      return done(null);
    },
  });

  let impactInput: object | undefined;

  const drawnBeds = new Set<string>();

  const sow = kit.operation({
    description: 'Sows seeds in a bed.',
    input: z.object({ bed: z.string(), seeds: z.int() }),
    output: z.object({ sown: z.int() }),
    refusal: z.object({ kind: z.literal('full') }),
    check: async (input, tx) => {
      if (input.bed === 'cellar') {
        throw new Error('the cellar has no soil');
      }

      checks.push({ bed: input.bed, actorID: tx.action.actor.id });

      const bed = await tx.db
        .selectFrom('garden_beds')
        .select(['event_id', 'is_full'])
        .where('name', '=', input.bed)
        .executeTakeFirst();

      if (bed?.is_full === 1) {
        await tx.readPayload(bed.event_id);

        return refuse({ kind: 'full' as const });
      }

      return [
        ...(bed === undefined ? [invalid('bed', 'name a bed the garden has')] : []),
        ...(input.seeds === 0 ? [invalid(['seeds'], 'sow at least one seed')] : []),
      ];
    },
    impact: async (input, tx) => {
      const bed = await tx.db
        .selectFrom('garden_beds')
        .select('bed_id')
        .where('name', '=', input.bed)
        .executeTakeFirst();

      impactInput = input;

      return {
        changesData: true,
        undoable: true,
        destinations: [],
        widensAccess: false,
        uses: bed === undefined ? [] : [{ type: 'garden.bed', id: bed.bed_id }],
      };
    },
    describe: (input) => {
      const bed = impactInput === input ? input.bed : 'missing impact';

      drawnBeds.add(bed);

      impactInput = undefined;

      return {
        sentence: 'Sow seeds',
        fields: [{ label: 'Bed', value: input.bed, edit: { path: ['bed'], kind: 'text' } }],
      };
    },
    apply: (_tx, input) => done({ sown: input.seeds }),
  });

  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-dug'],
    reset: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
    apply: async (db, event) => {
      const dug = z.object({ name: z.string(), isFull: z.boolean() }).parse(event.clear);

      const row = {
        bed_id: event.subject.id,
        event_id: event.eventID,
        is_full: dug.isFull ? 1 : 0,
      };

      await db
        .insertInto('garden_beds')
        .values({ name: dug.name, ...row })
        .onConflict((conflict) => conflict.column('name').doUpdateSet(row))
        .execute();
    },
    forget: async (db) => {
      await db.deleteFrom('garden_beds').execute();
    },
  });

  const garden = kit.feature({
    operations: { 'garden.dig': dig, 'garden.sow': sow },
    projections: [beds],
  });

  const testHost = await startTestHost({
    features: [garden],
    policy: async (_tx, input) => {
      asked.push(input);

      if (input.operation === 'garden.sow') {
        await ruling.during();
      }

      const kind = input.operation === 'garden.sow' && input.check.kind === 'new' ? 'ask' : 'allow';

      return { kind, reason: { text: 'the rules say so', credits: [] } };
    },
  });

  const capability = testHost.capability();

  return {
    checks,
    drawnBeds,
    ruling,
    capability,
    readSowRulingCount: () => asked.filter((input) => input.operation === 'garden.sow').length,
    dig: async (name: string, isFull: boolean) => {
      const dug = await capability.act('garden.dig', { name, isFull });

      invariant(dug.kind === 'done', `the bed ${name} was not dug`);
    },
    fill: (name: string) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.bed-dug',
          subject: tx.newSubject('garden.bed'),
          clear: { name, isFull: true },
        }),
      ),

    // Digs the bed again in another place, and returns the new bed.
    move: (name: string) =>
      testHost.write(garden, async (tx) => {
        const subject = tx.newSubject('garden.bed');

        await tx.append({ kind: 'garden.bed-dug', subject, clear: { name, isFull: false } });

        return subject;
      }),
    closeCards: (bed: SubjectRef & { readonly type: 'garden.bed' }) =>
      testHost.write(garden, (tx) => tx.withdrawQuestions(bed)),
    readPayloads: (result: ActionResult) => {
      invariant('actionID' in result, 'only a recorded action has records');

      return testHost.readActionPayloads(result.actionID);
    },
    readOpenQuestions: async () => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions were not read');

      return listed.value;
    },
    askToSow: async (bed: string) => {
      const sowing = await capability.act('garden.sow', { bed, seeds: 3 });

      invariant(sowing.kind === 'asked', 'sowing did not ask');

      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions were not read');

      const drawn = listed.value[0]?.description;

      invariant(drawn?.kind === 'drawn', 'the question was not drawn');

      return { questionID: sowing.questionID, seenDescriptionVersion: drawn.version };
    },
  };
}

test('it records the refusal of a check, raises no question and asks no rule, under a rule that would ask', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', true);

  const result = await ctx.capability.act('garden.sow', { bed: 'north', seeds: 3 });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'full' },
  });

  const open = await ctx.readOpenQuestions();
  const payloads = await ctx.readPayloads(result);

  expect({ rulings: ctx.readSowRulingCount(), open }).toStrictEqual({ rulings: 0, open: [] });

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: { kind: 'refused', actionID: expect.any(String), refusal: { kind: 'full' } },
    },
  });
});

test('it returns each issue a check finds, unrecorded, and asks no rule', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.sow', { bed: 'attic', seeds: 0 });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['bed'], message: 'name a bed the garden has' },
      { path: ['seeds'], message: 'sow at least one seed' },
    ],
  });

  const open = await ctx.readOpenQuestions();

  expect({ rulings: ctx.readSowRulingCount(), open }).toStrictEqual({ rulings: 0, open: [] });
});

test('it refuses an action that stops being able to work while the rules decide, and raises no question', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);

  const deciding = Promise.withResolvers<void>();
  const decided = Promise.withResolvers<void>();

  ctx.ruling.during = () => {
    deciding.resolve();

    return decided.promise;
  };

  const sowing = ctx.capability.act('garden.sow', { bed: 'north', seeds: 3 });

  await deciding.promise;

  // The store takes one transaction at a time, so this one waits until the rules decide, and then
  // commits before the sowing does.
  const filling = ctx.fill('north');

  decided.resolve();

  await filling;

  const result = await sowing;
  const open = await ctx.readOpenQuestions();

  expect({ result, open }).toStrictEqual({
    result: { kind: 'refused', actionID: expect.any(String), refusal: { kind: 'full' } },
    open: [],
  });
});

test('it closes a card by what the action uses as the card goes up, when that changed while the rules decided', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);

  const deciding = Promise.withResolvers<void>();
  const decided = Promise.withResolvers<void>();

  ctx.ruling.during = () => {
    deciding.resolve();

    return decided.promise;
  };

  const sowing = ctx.capability.act('garden.sow', { bed: 'north', seeds: 3 });

  await deciding.promise;

  const moving = ctx.move('north');

  decided.resolve();

  const moved = await moving;
  const asked = await sowing;
  const closed = await ctx.closeCards(moved);

  expect({ asked: asked.kind, closed }).toStrictEqual({ asked: 'asked', closed: 1 });
});

test('it gives the check who acts, as the call is made and as its card goes up', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);
  await ctx.capability.act('garden.sow', { bed: 'north', seeds: 3 });

  expect(ctx.checks).toStrictEqual([
    { bed: 'north', actorID: 'owner' },
    { bed: 'north', actorID: 'owner' },
  ]);
});

test('it fails the action when the check throws', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.sow', { bed: 'cellar', seeds: 3 });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'the check of garden.sow failed: the cellar has no soil',
  });
});

test('it never checks a call again when it is approved as it was', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);

  const question = await ctx.askToSow('north');

  ctx.checks.splice(0);

  const answered = await ctx.capability.act('kernel.answer', { ...question, choice: 'approve' });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done', value: { sown: 3 } } },
  });

  expect(ctx.checks).toStrictEqual([]);
});

test('it checks impact on the same input before each drawing through approval with edits', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);
  await ctx.dig('south', false);

  const question = await ctx.askToSow('north');

  const answered = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'south' }],
  });

  invariant(answered.kind === 'done', answered.kind);

  expect({ beds: [...ctx.drawnBeds], answer: answered.value }).toStrictEqual({
    beds: ['north', 'south'],
    answer: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: expect.any(String),
        value: { sown: 3 },
        sources: [],
        edits: [{ path: ['bed'], label: 'Bed', value: 'south' }],
      },
    },
  });
});

test('it checks an input the user edited again, and leaves the question open', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);
  await ctx.dig('south', true);

  const question = await ctx.askToSow('north');

  const invalidEdit = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'attic' }],
  });

  const refusedEdit = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'south' }],
  });

  expect([invalidEdit, refusedEdit]).toMatchObject([
    {
      kind: 'done',
      value: {
        kind: 'invalid-edit',
        issues: [{ path: ['bed'], message: 'name a bed the garden has' }],
      },
    },
    {
      kind: 'done',
      value: { kind: 'not-run', result: { kind: 'refused', refusal: { kind: 'full' } } },
    },
  ]);

  const open = await ctx.readOpenQuestions();

  expect(open).toHaveLength(1);
});

test('it shows in activity what the check of an edited approval read before it refused', async () => {
  const ctx = await setupTest();

  await ctx.dig('north', false);

  const full = await ctx.fill('south');
  const question = await ctx.askToSow('north');

  const answered = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'south' }],
  });

  const activity = await ctx.capability.act('kernel.activity', { about: full.subject });

  invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  expect({
    answer: answered.value.kind,
    records: activity.value.records.map((record) => [record.operation, record.sources]),
  }).toStrictEqual({
    answer: 'not-run',
    records: [
      [
        'kernel.answer',
        [
          { type: 'kernel.question', id: question.questionID },
          { type: 'kernel.action', id: expect.any(String) },
          { type: 'garden.bed', id: full.subject.id },
        ],
      ],
    ],
  });
});
