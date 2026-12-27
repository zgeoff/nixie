import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

async function setupTest() {
  const ports = createKernelPorts();

  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds.',
    input: z.object({ seeds: z.string().trim() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant ${input.seeds}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // Reads the action behind a card through the kernel's port, and gives it back.
  const peek = kit.operation({
    description: 'Reads what a card asks about.',
    input: z.object({ questionID: z.string() }),
    output: z.unknown(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Peek.', fields: [] }),
    apply: async (tx, input) => {
      const questionID = QUESTION_SCHEMAS.questionID.parse(input.questionID);

      const asked = await ports.readAskedAction(tx.wired, { questionID });

      return done(asked?.input ?? null);
    },
  });

  const garden = kit.feature({ operations: { 'garden.plant': plant, 'garden.peek': peek } });

  const testHost = await startTestHost({
    features: [garden],
    ports,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'garden.plant' && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },
      }),
  });

  const you = testHost.capability();

  return {
    you,
    askToPlant: async (seeds: string) => {
      const asked = await you.act('garden.plant', { seeds });

      invariant(asked.kind === 'asked', asked.kind);

      return asked;
    },
    read: (questionID: string) =>
      testHost.host.readPorts((wired) =>
        ports.readAskedAction(wired, {
          questionID: QUESTION_SCHEMAS.questionID.parse(questionID),
        }),
      ),
    readByID: (actionID: ActionID) =>
      testHost.host.readPorts((wired) => ports.readAskedAction(wired, { actionID })),
  };
}

test('it gives the action behind a card, with its input', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant('beans');
  const action = await ctx.read(asked.questionID);

  expect(action).toStrictEqual({
    actionID: asked.actionID,
    operation: 'garden.plant',
    input: { seeds: 'beans' },
  });
});

test('it gives an action by its own ID, with its input as the operation reads it', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant('  beans ');
  const action = await ctx.readByID(asked.actionID);

  expect(action).toStrictEqual({
    actionID: asked.actionID,
    operation: 'garden.plant',
    input: { seeds: 'beans' },
  });
});

test('it gives the input as the operation reads it', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant('  beans ');
  const action = await ctx.read(asked.questionID);

  expect(action?.input).toStrictEqual({ seeds: 'beans' });
});

test('it gives null once the action was forgotten', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant('beans');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: asked.actionID } });

  const action = await ctx.read(asked.questionID);

  const again = await ctx.you.act('kernel.forget', {
    subject: { type: 'kernel.action', id: asked.actionID },
  });

  expect(action).toBeNull();
  expect(again).toMatchObject({ kind: 'done', value: { erasedEvents: 0 } });
});

test('it keeps the result that quoted a forgotten action', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant('beans');
  const peeked = await ctx.you.act('garden.peek', { questionID: asked.questionID });

  invariant(peeked.kind === 'done', peeked.kind);

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: asked.actionID } });

  const found = await ctx.you.act('kernel.result', { actionID: peeked.actionID });

  expect([peeked.sources, found]).toStrictEqual([
    [{ type: 'kernel.action', id: asked.actionID }],
    {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        input: { kind: 'present', value: { questionID: asked.questionID } },
        result: peeked,
      },
      sources: [],
    },
  ]);
});
