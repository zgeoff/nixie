import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { Policy } from '../host/types.ts';
import { startTestHost } from '../test-utils/index.ts';
import { done } from './done.ts';

async function setupTest(policy?: Policy) {
  const used: string[] = [];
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
    ...(policy === undefined ? {} : { policy }),
  });

  return { used, capability: testHost.capability() };
}

test('it denies an action that uses a thing the work was not given', async () => {
  const ctx = await setupTest();

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake'] }],
  );

  const taken = [
    await given.actUnchecked('shed.take', { tool: 'rake' }),
    await given.actUnchecked('shed.take', { tool: 'spade' }),
  ];

  expect(taken).toMatchObject([
    { kind: 'done' },
    { kind: 'denied', reason: { text: 'this work was not given that shed.tool' } },
  ]);

  expect(ctx.used).toStrictEqual(['rake']);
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

  expect(taken).toMatchObject({
    kind: 'denied',
  });
});

test('it holds an approval that edits the action to the same limits', async () => {
  const ctx = await setupTest((_wired, input) =>
    Promise.resolve({
      kind: input.check.kind === 'new' && input.operation === 'shed.take' ? 'ask' : 'allow',
      reason: { text: 'look first', credits: [] },
    }),
  );

  const given = ctx.capability.narrowUnchecked(
    ['shed.take'],
    [],
    [{ type: 'shed.tool', in: ['rake'] }],
  );

  const asked = await given.actUnchecked('shed.take', { tool: 'rake' });

  invariant(asked.kind === 'asked', 'the action was not asked about');

  const read = await ctx.capability.act('kernel.questions', { state: 'open' });

  invariant(read.kind === 'done', 'the questions were not read');

  const description = read.value[0]?.description;

  invariant(description?.kind === 'drawn', 'the question has no description');

  await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: description.version,
    edits: [{ path: ['tool'], value: 'spade' }],
  });

  expect(ctx.used).toStrictEqual([]);
});
