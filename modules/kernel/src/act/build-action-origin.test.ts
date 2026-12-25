import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildMarket } from '../test-utils/build-market.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionOrigin, Policy, UntypedCapability } from '../types.ts';

async function setupTest() {
  const described = z.object({ version: z.string() });
  const openQuestions = z.array(z.object({ id: z.string(), description: described }));
  const heard: { hook: string; opens: boolean; opensNorth: boolean; opensSouth: boolean }[] = [];
  const NORTH = { type: 'garden.bed', id: 'north' };
  const SOUTH = { type: 'garden.bed', id: 'south' };

  // What each hook hears its caller may do.
  const note = (hook: string, action: ActionOrigin) => {
    heard.push({
      hook,
      opens: action.mayUse('shed.open'),
      opensNorth: action.mayUse('shed.open', [NORTH]),
      opensSouth: action.mayUse('shed.open', [NORTH, SOUTH]),
    });
  };

  const buildFeatures = (hasShed = true) => {
    const gardenKit = defineFeature<object>()({
      name: 'garden',
      subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
      migrations: [],
    });

    const tend = gardenKit.operation({
      description: 'Tends the garden.',
      input: z.object({}),
      output: z.null(),
      check: (_input, tx) => {
        note('check', tx.action);
      },
      impact: (_input, tx) => {
        note('impact', tx.action);

        return { changesData: true, undoable: true, destinations: [], widensAccess: false };
      },
      describe: () => ({ sentence: 'Tend the garden.', fields: [] }),
      prepare: (_input, context) => {
        note('prepare', context.action);

        return Promise.resolve();
      },
      apply: (tx) => {
        note('apply', tx.action);

        return done(null);
      },
    });

    const post = gardenKit.operation({
      description: 'Posts a seed packet.',
      input: z.object({}),
      output: z.null(),
      impact: (_input, tx) => {
        note('impact', tx.action);

        return {
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'address', id: 'robin@post.example' }],
          widensAccess: false,
          uses: [],
          price: 0,
        };
      },
      describe: () => ({ sentence: 'Post a seed packet.', fields: [] }),
      apply: (tx) => tx.send({}),
      send: {
        intent: z.object({}),
        attempt: (_intent, context) => {
          note('attempt', context.action);

          return Promise.resolve(null);
        },
        retry: { kind: 'never' },
        record: () => Promise.resolve(done(null)),
      },
    });

    const garden = gardenKit.feature({
      operations: { 'garden.tend': tend, 'garden.post': post },
    });

    const shedKit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

    const open = shedKit.operation({
      description: 'Opens the shed.',
      input: z.object({}),
      output: z.null(),
      impact: () => ({
        changesData: false,
        undoable: true,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: 'Open the shed.', fields: [] }),
      apply: () => done(null),
    });

    const shed = shedKit.feature({ operations: hasShed ? { 'shed.open': open } : {} });

    return [garden, shed, buildMarket()] as const;
  };

  const rule: { asks: boolean } = { asks: false };

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind:
        rule.asks && input.check.kind === 'new' && input.operation === 'garden.tend'
          ? 'ask'
          : 'allow',
      reason: { text: 'fine', credits: [] },
    });

  const testHost = await startTestHost({ features: buildFeatures(), policy });

  // Approves the one question that waits.
  const approveOpen = async (you: UntypedCapability) => {
    const listed = await you.actByName('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'the questions read');

    const [question] = openQuestions.parse(listed.value);

    invariant(question !== undefined, 'one question waits');

    return you.actByName('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.description.version,
    });
  };

  return { testHost, heard, rule, buildFeatures, approveOpen };
}

test('it tells each hook of an action what its caller may do, and on which things', async () => {
  const ctx = await setupTest();

  const caller = ctx.testHost
    .capability(['garden.tend', 'shed.open'])
    .narrowByName(['garden.tend', 'shed.open'], [], [{ type: 'garden.bed', in: ['north'] }]);

  await caller.actByName('garden.tend', {});

  const may = { opens: true, opensNorth: true, opensSouth: false };

  expect(ctx.heard).toStrictEqual([
    { hook: 'check', ...may },
    { hook: 'impact', ...may },
    { hook: 'prepare', ...may },
    { hook: 'impact', ...may },
    { hook: 'apply', ...may },
  ]);
});

test('it says that a caller holds nothing outside its reach, though the rules would allow it', async () => {
  const ctx = await setupTest();

  await ctx.testHost.capability(['garden.tend']).actByName('garden.tend', {});

  expect(ctx.heard.map((one) => one.opens)).toStrictEqual([false, false, false, false, false]);
});

test('it gives the same reply before a card and after its answer, across a restart', async () => {
  const ctx = await setupTest();

  ctx.rule.asks = true;

  const asked = await ctx.testHost
    .capability(['garden.tend', 'shed.open'])
    .narrowByName(['garden.tend', 'shed.open'], [], [{ type: 'garden.bed', in: ['north'] }])
    .actByName('garden.tend', {});

  invariant(asked.kind === 'asked', `the rules ask first, got ${asked.kind}`);

  const before = ctx.heard.splice(0);

  const restarted = await ctx.testHost.restart(ctx.buildFeatures());
  const answered = await ctx.approveOpen(restarted.capability());

  const may = { opens: true, opensNorth: true, opensSouth: false };

  expect({
    before,
    applied: ctx.heard.find((one) => one.hook === 'apply'),
    others: ctx.heard.filter((one) => !one.opens || !one.opensNorth || one.opensSouth),
    answered,
  }).toStrictEqual({
    before: [
      { hook: 'check', ...may },
      { hook: 'impact', ...may },
      { hook: 'check', ...may },
      { hook: 'impact', ...may },
    ],
    applied: { hook: 'apply', ...may },
    others: [],
    answered: expect.objectContaining({
      kind: 'done',
      value: { kind: 'answered', result: expect.objectContaining({ kind: 'done' }) },
    }),
  });
});

test('it gives the same reply to a send that no card held, once a restart let it go', async () => {
  const ctx = await setupTest();

  await ctx.testHost.capability().actByName('kernel.pause', {});
  await ctx.testHost.capability(['garden.post', 'shed.open']).actByName('garden.post', {});

  ctx.heard.splice(0);

  const restarted = await ctx.testHost.restart(ctx.buildFeatures());

  await restarted.capability().actByName('kernel.resume', {});

  await waitForQuiet();

  expect(ctx.heard).toStrictEqual([
    { hook: 'impact', opens: true, opensNorth: true, opensSouth: true },
    { hook: 'attempt', opens: true, opensNorth: true, opensSouth: true },
  ]);
});

test('it says that a caller holds an operation no more once the operation has gone', async () => {
  const ctx = await setupTest();
  const restarted = await ctx.testHost.restart(ctx.buildFeatures(false));

  await restarted.capability().actByName('garden.tend', {});

  expect(ctx.heard.at(-1)?.opens).toBe(false);
});

test('it answers for what a feature brings from the entry of the reach that stands for it', async () => {
  const ctx = await setupTest();

  await ctx.testHost
    .capability(['market.open'])
    .actByName('market.open', { name: 'bakery', words: ['greet', 'wave'] });

  const all = ctx.testHost.capability();
  const some = all.narrowByName(all.reach, [], [{ type: 'market', in: ['bakery.greet'] }]);

  expect([
    some.origin.mayUse('bakery.greet'),
    some.origin.mayUse('bakery.wave'),
    ctx.testHost.capability(['market.open']).origin.mayUse('bakery.greet'),
  ]).toStrictEqual([true, false, false]);
});
