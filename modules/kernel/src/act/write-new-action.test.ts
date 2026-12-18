import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { EventEnvelope } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const shape = {
    input: z.object({ bed: z.string() }),
    output: z.object({ rows: z.int() }),
    describe: () => ({ sentence: 'Count the rows of a bed.', fields: [] }),
    apply: () => done({ rows: 4 }),
  };

  const garden = kit.feature({
    operations: {
      'garden.count': kit.operation({
        ...shape,
        description: 'Counts the rows of a bed.',
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
      }),
      'garden.dig': kit.operation({
        ...shape,
        description: 'Digs a bed and counts its rows.',
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
      }),
    },
  });

  const testHost = await startTestHost({ features: [garden] });

  return {
    ...testHost,
    readActionClear: async (result: ActionResult) => {
      invariant('actionID' in result, 'only a recorded action has records');

      const actionID = result.actionID;

      const controller = new AbortController();

      const clear: EventEnvelope['clear'][] = [];

      for await (const event of testHost
        .capability(undefined, { inspection: true })
        .follow(0, controller.signal)) {
        if (event.subject.id === actionID) {
          clear.push(event.clear);
        }

        if (event.subject.id === actionID && event.kind === 'kernel.action-settled') {
          controller.abort();
        }
      }

      return clear;
    },
  };
}

test('#act marks an inspection read routine in its started and settled records', async () => {
  const ctx = await setupTest();

  const result = await ctx
    .capability(undefined, { inspection: true })
    .actUnchecked('garden.count', { bed: 'herb' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { rows: 4 },
    sources: [],
  });

  const clear = await ctx.readActionClear(result);

  expect(clear).toStrictEqual([
    expect.objectContaining({ operation: 'garden.count', routine: true }),
    expect.objectContaining({ phase: 'before-prepare', ruling: 'allow', routine: true }),
    expect.objectContaining({ phase: 'commit', ruling: 'allow', routine: true }),
    expect.objectContaining({ state: 'done', routine: true }),
  ]);
});

test('#act leaves a read outside inspection unmarked', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability().actUnchecked('garden.count', { bed: 'herb' });
  const clear = await ctx.readActionClear(result);

  expect(clear).toStrictEqual<unknown[]>([
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
  ]);
});

test('#act leaves an inspection that changes data unmarked', async () => {
  const ctx = await setupTest();

  const result = await ctx
    .capability(undefined, { inspection: true })
    .actUnchecked('garden.dig', { bed: 'herb' });

  const clear = await ctx.readActionClear(result);

  expect(clear).toStrictEqual<unknown[]>([
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
  ]);
});
