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
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const shape = {
    input: z.object({ bed: z.string() }),
    output: z.object({ rows: z.int() }),
    describe: () => ({ sentence: 'Count the rows of a bed.', fields: [] }),
    apply: () => done({ rows: 4 }),
  };

  const look = kit.operation({
    ...shape,
    input: z.object({ eventID: z.string() }),
    description: 'Looks at what was planted.',
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    apply: async (tx, input) => {
      const read = await tx.readPayloads([input.eventID]);

      return done({ rows: read.size });
    },
  });

  const squint = kit.operation({
    ...shape,
    input: z.object({ eventID: z.string() }),
    description: 'Looks at what was planted, and fails.',
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    apply: async (tx, input) => {
      await tx.readPayloads([input.eventID]);

      throw new Error('the light is poor');
    },
  });

  const plant = kit.operation({
    ...shape,
    output: z.object({ eventID: z.string() }),
    description: 'Plants a bed.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    apply: async (tx) => {
      const subject = tx.newSubject('garden.bed');

      const planted = await tx.append({ kind: 'garden.planted', subject });

      return done({ eventID: planted.eventID });
    },
  });

  const garden = kit.feature({
    projections: [
      kit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.planted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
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
      'garden.plant': plant,
      'garden.look': look,
      'garden.squint': squint,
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
    .actByName('garden.count', { bed: 'herb' });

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

test('#act keeps no list of what an inspection read, and still tells the caller', async () => {
  const ctx = await setupTest();
  const planted = await ctx.capability().act('garden.plant', { bed: 'herb' });

  invariant(planted.kind === 'done', 'the bed is planted');

  const result = await ctx
    .capability(undefined, { inspection: true })
    .act('garden.look', { eventID: planted.value.eventID });

  const clear = await ctx.readActionClear(result);

  expect({ result, settled: clear.at(-1) }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      value: { rows: 1 },
      sources: [{ type: 'garden.bed', id: expect.any(String) }],
    },
    settled: { state: 'done', reads: [], routine: true },
  });
});

test('#act keeps no list of what an inspection read before it failed', async () => {
  const ctx = await setupTest();
  const planted = await ctx.capability().act('garden.plant', { bed: 'herb' });

  invariant(planted.kind === 'done', 'the bed is planted');

  const result = await ctx
    .capability(undefined, { inspection: true })
    .act('garden.squint', { eventID: planted.value.eventID });

  const clear = await ctx.readActionClear(result);

  expect(clear.at(-1)).toStrictEqual({ state: 'failed', reads: [] });
});

test('#act leaves a read outside inspection unmarked', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability().actByName('garden.count', { bed: 'herb' });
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
    .actByName('garden.dig', { bed: 'herb' });

  const clear = await ctx.readActionClear(result);

  expect(clear).toStrictEqual<unknown[]>([
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    expect.not.objectContaining({ routine: true }),
    { changesData: true },
    expect.not.objectContaining({ routine: true }),
  ]);
});
