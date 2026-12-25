import { expect, test } from 'bun:test';
import { seedDamagedClear } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      season: { shortIDPrefix: 'ssn', forget: 'plain' },
    },
    migrations: [],
  });

  const change = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  // A plan for a bed, which the owner approves; each newer plan for the bed replaces the older.
  const plan = kit.operation({
    description: 'Plans a bed.',
    input: z.object({ bed: z.string(), crop: z.string() }),
    output: z.null(),
    impact: (input) => ({
      ...change,
      uses: [{ type: 'garden.bed', id: input.bed }],
      replacesOlder: true,
    }),
    describe: (input) => ({ sentence: `Plant ${input.crop} in ${input.bed}`, fields: [] }),
    apply: () => done(null),
  });

  // A note about a bed, which the owner approves and which replaces nothing.
  const note = kit.operation({
    description: 'Notes something about a bed.',
    input: z.object({ bed: z.string() }),
    output: z.null(),
    impact: (input) => ({ ...change, uses: [{ type: 'garden.bed', id: input.bed }] }),
    describe: (input) => ({ sentence: `Note ${input.bed}`, fields: [] }),
    apply: () => done(null),
  });

  // A look at a bed, which the rules allow outright.
  const look = kit.operation({
    description: 'Looks at a bed.',
    input: z.object({ bed: z.string() }),
    output: z.null(),
    impact: (input) => ({
      ...change,
      uses: [{ type: 'garden.bed', id: input.bed }],
      replacesOlder: true,
    }),
    describe: (input) => ({ sentence: `Look at ${input.bed}`, fields: [] }),
    apply: () => done(null),
  });

  const till = kit.operation({
    description: 'Tills a bed, which changes it.',
    input: z.object({ bed: z.string() }),
    output: z.object({ withdrawn: z.int() }),
    impact: () => change,
    describe: (input) => ({ sentence: `Till ${input.bed}`, fields: [] }),
    apply: async (tx, input) =>
      done({ withdrawn: await tx.withdrawQuestions({ type: 'garden.bed', id: input.bed }) }),
  });

  const testHost = await startTestHost({
    features: [
      kit.feature({
        operations: {
          'garden.plan': plan,
          'garden.note': note,
          'garden.look': look,
          'garden.till': till,
        },
      }),
    ],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'helper', label: 'Helper' },
      { id: 'neighbour', label: 'Neighbour' },
    ],
    policy: (_wired, input) =>
      Promise.resolve({
        kind:
          input.check.kind === 'new' && ['garden.plan', 'garden.note'].includes(input.operation)
            ? 'ask'
            : 'allow',
        reason: { text: 'the owner looks first', credits: [] },
      }),
  });

  const owner = testHost.capability();

  const capabilityFor = (actorID: 'helper' | 'neighbour', cause: readonly SubjectRef[]) =>
    testHost.host.capability(
      { id: actorID, label: actorID },
      ['garden.plan', 'garden.note', 'garden.look'],
      { cause },
    );

  return {
    owner,
    capabilityFor,
    damageStart: async (actionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.started_event_id);
    },
    readQuestionState: async (questionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_questions')
          .select('state')
          .where('question_id', '=', questionID)
          .executeTakeFirstOrThrow(),
      );

      return row.state;
    },
    readQuestions: async () => {
      const read = await owner.act('kernel.questions', {});

      invariant(read.kind === 'done', 'the questions were not read');

      return read.value.map((question) => ({
        operation: question.operation,
        state: question.state,
      }));
    },
  };
}

test('it withdraws the older card of the same actor and cause when a newer proposal about the same thing asks', async () => {
  const ctx = await setupTest();

  const helper = ctx.capabilityFor('helper', [{ type: 'garden.season', id: 'spring' }]);

  await helper.act('garden.plan', { bed: 'north', crop: 'beans' });
  await helper.act('garden.plan', { bed: 'north', crop: 'peas' });

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([
    {
      operation: 'garden.plan',
      state: {
        kind: 'withdrawn',
        by: { kind: 'changed', subject: { type: 'garden.bed', id: 'north' } },
        atMs: expect.any(Number),
      },
    },
    { operation: 'garden.plan', state: { kind: 'open' } },
  ]);
});

test.each([
  {
    name: 'another actor',
    first: { actorID: 'neighbour', cause: [{ type: 'garden.season', id: 'spring' }] },
    second: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    bed: 'north',
  },
  {
    name: 'another cause',
    first: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'autumn' }] },
    second: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    bed: 'north',
  },
  {
    name: 'no cause',
    first: { actorID: 'helper', cause: [] },
    second: { actorID: 'helper', cause: [] },
    bed: 'north',
  },
  {
    name: 'another thing',
    first: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    second: { actorID: 'helper', cause: [{ type: 'garden.season', id: 'spring' }] },
    bed: 'south',
  },
] as const)('it keeps the older card of $name', async (row) => {
  const ctx = await setupTest();

  await ctx
    .capabilityFor(row.first.actorID, row.first.cause)
    .act('garden.plan', { bed: 'north', crop: 'beans' });

  await ctx
    .capabilityFor(row.second.actorID, row.second.cause)
    .act('garden.plan', { bed: row.bed, crop: 'peas' });

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([
    { operation: 'garden.plan', state: { kind: 'open' } },
    { operation: 'garden.plan', state: { kind: 'open' } },
  ]);
});

test('it withdraws the older card for a newer proposal when the record of the older action is damaged', async () => {
  const ctx = await setupTest();

  const helper = ctx.capabilityFor('helper', [{ type: 'garden.season', id: 'spring' }]);

  const older = await helper.act('garden.plan', { bed: 'north', crop: 'beans' });

  invariant(older.kind === 'asked', `the plan ended ${older.kind}`);

  await ctx.damageStart(older.actionID);

  const newer = await helper.act('garden.plan', { bed: 'north', crop: 'peas' });
  const state = await ctx.readQuestionState(older.questionID);

  expect({ newer: newer.kind, older: state }).toStrictEqual({ newer: 'asked', older: 'withdrawn' });
});

test('it keeps the older card when the newer proposal is allowed outright', async () => {
  const ctx = await setupTest();

  const helper = ctx.capabilityFor('helper', [{ type: 'garden.season', id: 'spring' }]);

  await helper.act('garden.plan', { bed: 'north', crop: 'beans' });
  await helper.act('garden.look', { bed: 'north' });

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([{ operation: 'garden.plan', state: { kind: 'open' } }]);
});

test('it keeps the older card when the newer proposal replaces nothing', async () => {
  const ctx = await setupTest();

  const helper = ctx.capabilityFor('helper', [{ type: 'garden.season', id: 'spring' }]);

  await helper.act('garden.plan', { bed: 'north', crop: 'beans' });
  await helper.act('garden.note', { bed: 'north' });

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([
    { operation: 'garden.plan', state: { kind: 'open' } },
    { operation: 'garden.note', state: { kind: 'open' } },
  ]);
});

test('#withdrawQuestions withdraws every open card that uses the thing, whoever asked, and counts them', async () => {
  const ctx = await setupTest();

  await ctx
    .capabilityFor('helper', [{ type: 'garden.season', id: 'spring' }])
    .act('garden.plan', { bed: 'north', crop: 'beans' });

  await ctx.capabilityFor('neighbour', []).act('garden.note', { bed: 'north' });
  await ctx.capabilityFor('neighbour', []).act('garden.note', { bed: 'south' });

  const tilled = await ctx.owner.act('garden.till', { bed: 'north' });

  expect(tilled).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { withdrawn: 2 },
    sources: [],
    changed: 'north',
  });

  const changed = {
    kind: 'withdrawn',
    by: { kind: 'changed', subject: { type: 'garden.bed', id: 'north' } },
    atMs: expect.any(Number),
  } as const;

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([
    { operation: 'garden.plan', state: changed },
    { operation: 'garden.note', state: changed },
    { operation: 'garden.note', state: { kind: 'open' } },
  ]);
});
