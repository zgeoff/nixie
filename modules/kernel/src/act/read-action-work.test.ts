import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID } from '../types.ts';

async function setupTest() {
  const ports = createKernelPorts();

  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Plant.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'garden.plant': plant } })],
    ports,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'garden.plant' && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },
      }),
  });

  return {
    you: testHost.capability(undefined, { cause: [{ type: 'garden.bed', id: 'north' }] }),
    read: (actionID: ActionID) =>
      testHost.host.readPorts((wired) => ports.readActionWork(wired, actionID)),
  };
}

test('it says whose work an action is, and that it goes on while its card is open', async () => {
  const ctx = await setupTest();
  const asked = await ctx.you.act('garden.plant', {});

  invariant(asked.kind === 'asked', asked.kind);

  const work = await ctx.read(asked.actionID);

  expect(work).toStrictEqual({
    cause: [{ type: 'garden.bed', id: 'north' }],
    isEnded: false,
  });
});

test('it says that an action has ended once you turned its card down', async () => {
  const ctx = await setupTest();
  const asked = await ctx.you.act('garden.plant', {});

  invariant(asked.kind === 'asked', asked.kind);

  await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const work = await ctx.read(asked.actionID);

  expect(work?.isEnded).toBe(true);
});

test('it answers null for an action that never began', async () => {
  const ctx = await setupTest();
  const work = await ctx.read(toTagged<ActionID>('action-9'));

  expect(work).toBeNull();
});
