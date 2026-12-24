import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Step } from '@heynixie/threads';
import { z } from 'zod';
import type { ToolOutcome, ToolStep, ToolSurface, ToolUse } from '../../types.ts';
import { buildScriptedSurface } from '../test-utils/build-scripted-surface.ts';
import { buildStepThread } from './build-step-thread.ts';

async function setupTest(forStep: (step: ToolStep) => ToolSurface) {
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });

  const garden = kit.feature({
    about: 'the vegetable patch.',
    operations: {
      'garden.dig': kit.operation({
        description: 'Digs a bed.',
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Digs a bed.', fields: [] }),
        input: z.strictObject({}),
        output: z.strictObject({}),
        apply: () => done({}),
      }),
    },
  });

  const testHost = await startTestHost({
    features: [garden],
    policy: () => Promise.resolve({ kind: 'ask', reason: { text: 'digging asks', credits: [] } }),
  });

  const capability = testHost.capability(['garden.dig']);

  const never = new AbortController().signal;

  const unused = 'this test uses no such part of a step';
  const refuse = () => Promise.reject(new Error(unused));

  const step: Step = {
    thread: { id: 'thread-1', run: null, openedAtMs: 0 },
    capability,
    unread: refuse,
    readPast: refuse,
    act: (key, operation, input) => capability.actByName(operation, input, { once: key }),
    findAction: (key, operation) => capability.findAction(operation, key),
    mayHaveActed: refuse,
    commit: refuse,
    within: refuse,
    network: { fetch: refuse, connect: refuse },
    stopped: never,
    interrupted: never,
    isForUser: false,
    forgotten: () => never,
  };

  const built = buildStepThread(
    step,
    { slots: 1, renderSystem: () => Promise.resolve('') },
    {
      forStep,
      hiddenOperations: [],
      wordMessages: () => Promise.resolve([]),
      readShortID: () => Promise.resolve(null),
      start: { atMs: 0, version: 'v-1', outage: null },
      knownTurns: new Map(),
      knownRecords: new Map(),
    },
  );

  return { step, thread: built.thread };
}

test('it keeps the short ID of the question that a use waits on, when the surface only looks its action up', async () => {
  const ctx = await setupTest((step) => {
    const useTool = async (use: ToolUse): Promise<ToolOutcome> => {
      const found = await step.findAction(use.toolUseID, 'garden.dig');

      return {
        kind: found?.kind === 'asked' ? 'asked' : 'failed',
        text: 'Waiting.',
        isError: false,
        sources: [],
        isPrivate: false,
      };
    };

    return {
      has: () => true,
      readTools: () => Promise.resolve({ loaded: [], carried: [], groups: [] }),
      use: useTool,
      findOperation: () => null,
    };
  });

  const asked = await ctx.step.act('use-1', 'garden.dig', {});

  const used = await ctx.thread.step.readKeyed({
    threadID: 'thread-1',
    toolUseID: 'use-1',
    name: 'garden_dig',
    input: {},
    seen: [],
    seenItems: [],
    loaded: null,
    signal: new AbortController().signal,
  });

  expect([used?.outcome.kind, used?.questionShortID]).toStrictEqual([
    'asked',
    asked.kind === 'asked' ? asked.shortID : 'not asked',
  ]);
});

test('it reads what became of a use by the name that the surface gives the tool', async () => {
  const ctx = await setupTest((step) => ({
    ...buildScriptedSurface([]).forStep(step),
    findOperation: (name) => (name === 'spade' ? 'garden.dig' : null),
  }));

  await ctx.step.act('use-1', 'garden.dig', {});

  const kept = await ctx.thread.step.readKept('use-1', 'spade');
  const unknown = await ctx.thread.step.readKept('use-1', 'garden_dig');

  expect([kept?.operation, kept?.result.kind, unknown]).toStrictEqual([
    'garden.dig',
    'asked',
    null,
  ]);
});
