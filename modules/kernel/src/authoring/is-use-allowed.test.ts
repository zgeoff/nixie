import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput } from '../types.ts';
import { done } from './done.ts';
import { isUseAllowed } from './is-use-allowed.ts';

async function setupTest() {
  const used: string[] = [];
  const asked: PolicyInput[] = [];
  const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });

  const take = kit.operation({
    description: 'Takes a tool from the shed.',
    input: z.object({ tool: z.string() }),
    output: z.null(),
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [{ type: 'shed.tool', id: input.tool }],
    }),
    describe: (input) => ({
      sentence: 'Take a tool',
      fields: [
        { label: 'Tool', value: input.tool, edit: { path: ['tool'], kind: 'text' as const } },
      ],
    }),
    apply: (_tx, input) => {
      used.push(input.tool);

      return done(null);
    },
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'shed.take': take } })],

    // Each new take of the spade or the hoe asks first; everything else is allowed.
    policy: (_wired, input) => {
      asked.push(input);

      const isAsking =
        input.check.kind === 'new' &&
        input.operation === 'shed.take' &&
        z.object({ tool: z.string() }).parse(input.input).tool !== 'rake';

      return Promise.resolve({
        kind: isAsking ? 'ask' : 'allow',
        reason: { text: 'look first', credits: [] },
      });
    },
  });

  const capability = testHost.capability();

  return {
    used,
    asked,
    capability,
    readDescriptionVersion: async () => {
      const read = await capability.act('kernel.questions', { state: 'open' });

      invariant(read.kind === 'done', 'the questions were not read');

      const description = read.value[0]?.description;

      invariant(description?.kind === 'drawn', 'the question has no description');

      return description.version;
    },
  };
}

test.each([
  { name: 'a type no limit names', limits: [], id: 'spade', allowed: true },
  {
    name: 'a listed thing',
    limits: [{ type: 'shed.tool', in: ['rake'] }],
    id: 'rake',
    allowed: true,
  },
  {
    name: 'an unlisted thing',
    limits: [{ type: 'shed.tool', in: ['rake'] }],
    id: 'spade',
    allowed: false,
  },
  {
    name: 'anything under an empty list',
    limits: [{ type: 'shed.tool', in: [] }],
    id: 'rake',
    allowed: false,
  },
  {
    name: 'a thing only one of two limits lists',
    limits: [
      { type: 'shed.tool', in: ['rake'] },
      { type: 'shed.tool', in: ['rake', 'spade'] },
    ],
    id: 'spade',
    allowed: false,
  },
  {
    name: 'a thing of a type only another limit names',
    limits: [{ type: 'shed.pot', in: [] }],
    id: 'spade',
    allowed: true,
  },
])('#isUseAllowed allows $name: $allowed', (row) => {
  expect(isUseAllowed(row.limits, { type: 'shed.tool', id: row.id })).toBe(row.allowed);
});

test('it denies an action that uses a thing the work was not given, and asks no rule', async () => {
  const ctx = await setupTest();

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake'] }],
  );

  const taken = await given.actUnchecked('shed.take', { tool: 'spade' });

  expect({ taken, asked: ctx.asked.length, used: ctx.used }).toStrictEqual({
    taken: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'this work was not given that shed.tool', credits: [] },
    },
    asked: 0,
    used: [],
  });
});

test('it gives the policy the things an allowed action uses', async () => {
  const ctx = await setupTest();

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake'] }],
  );

  await given.actUnchecked('shed.take', { tool: 'rake' });

  expect(ctx.asked.at(-1)?.impact.uses).toStrictEqual([{ type: 'shed.tool', id: 'rake' }]);
});

test('it never widens what an outer limit allows', async () => {
  const ctx = await setupTest();

  const outer = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake'] }],
  );

  const inner = outer.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake', 'spade'] }],
  );

  const taken = await inner.actUnchecked('shed.take', { tool: 'spade' });

  expect(taken).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: { text: 'this work was not given that shed.tool', credits: [] },
  });
});

test('it runs an approved action that the limit allows', async () => {
  const ctx = await setupTest();

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['spade'] }],
  );

  const asked = await given.actUnchecked('shed.take', { tool: 'spade' });

  invariant(asked.kind === 'asked', 'the action was not asked about');

  await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: await ctx.readDescriptionVersion(),
  });

  expect(ctx.used).toStrictEqual(['spade']);
});

test('it holds an approval that edits the action to the same limits', async () => {
  const ctx = await setupTest();

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['spade'] }],
  );

  const asked = await given.actUnchecked('shed.take', { tool: 'spade' });

  invariant(asked.kind === 'asked', 'the action was not asked about');

  await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: await ctx.readDescriptionVersion(),
    edits: [{ path: ['tool'], value: 'hoe' }],
  });

  expect(ctx.used).toStrictEqual([]);
});
