import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { declined } from '../feature-kit/declined.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ReadTx } from '../types.ts';

async function setupTest() {
  const shedKit = defineFeature<object>()({
    name: 'shed',
    subjects: { tool: { shortIDPrefix: 'tol', forget: 'plain' } },
    migrations: [],
  });

  const forgetTool = shedKit.port(async (tx, toolID: string) => {
    await tx.forget({ type: 'shed.tool', id: toolID });
  });

  const forgetThenDecline = shedKit.port(async (tx, toolID: string) => {
    await tx.forget({ type: 'shed.tool', id: toolID });

    return declined(undefined);
  });

  const shed = shedKit.feature({
    operations: {},
    projections: [
      shedKit.projection({
        name: 'tools',
        version: 1,
        kinds: ['shed.tool-kept'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const gardenKit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const shape = {
    description: 'Clears an item.',
    input: z.object({ id: z.string() }),
    output: z.null(),
  };

  const impact = { changesData: true, undoable: false, destinations: [], widensAccess: false };
  const draws = { count: 0 };

  const describeAs =
    (type: string) =>
    async (input: z.infer<typeof shape.input>, tx: Pick<ReadTx<never>, 'readIsErased'>) => {
      const isErased = await tx.readIsErased({ type, id: input.id });

      draws.count += 1;

      return {
        sentence: isErased ? 'Clear an item that is gone.' : 'Clear the spade.',
        fields: [],
      };
    };

  const garden = gardenKit.feature({
    operations: {
      'garden.forget-bed': gardenKit.operation({
        ...shape,
        impact: () => impact,
        describe: describeAs('garden.bed'),
        apply: async (tx, input) => {
          await tx.forget({ type: 'garden.bed', id: input.id });

          return done(null);
        },
      }),
      'garden.forget-tool': gardenKit.operation({
        ...shape,
        impact: (input) => ({ ...impact, uses: [{ type: 'shed.tool', id: input.id }] }),
        describe: describeAs('shed.tool'),
        apply: async (tx, input) => {
          await forgetTool(tx.wired, input.id);

          return done(null);
        },
      }),
      'garden.tidy': gardenKit.operation({
        ...shape,
        impact: () => impact,
        describe: describeAs('shed.tool'),
        apply: async (tx, input) => {
          await forgetTool(tx.wired, input.id);

          return done(null);
        },
      }),
      'garden.try-forget': gardenKit.operation({
        ...shape,
        impact: (input) => ({ ...impact, uses: [{ type: 'shed.tool', id: input.id }] }),
        describe: describeAs('shed.tool'),
        apply: async (tx, input) => {
          await forgetThenDecline(tx.wired, input.id);

          return done(null);
        },
      }),
    },
    projections: [
      gardenKit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.bed-dug'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({ features: [shed, garden] });

  const you = testHost.capability();

  await testHost.write(garden, (tx) =>
    tx.append({ kind: 'garden.bed-dug', subject: { type: 'garden.bed', id: 'item-1' } }),
  );

  await testHost.write(shed, (tx) =>
    tx.append({ kind: 'shed.tool-kept', subject: { type: 'shed.tool', id: 'item-1' } }),
  );

  return {
    draws,

    // Runs the operation on the item, and gives the sentence that Activity keeps.
    readReceipt: async (operation: string) => {
      const result = await you.actByName(operation, { id: 'item-1' });

      invariant(result.kind === 'done', () => `the action ended ${result.kind}`);

      const page = await you.act('kernel.activity', {});

      invariant(page.kind === 'done', () => `the activity read ended ${page.kind}`);

      return page.value.records.find((record) => record.operation === operation)?.summary?.sentence;
    },
  };
}

test.each([
  ["an item of the operation's own feature", 'garden.forget-bed'],
  ["another feature's item that the operation says it uses", 'garden.forget-tool'],
])('it finds a forget of %s, so the receipt keeps none of its words', async (_name, operation) => {
  const ctx = await setupTest();
  const receipt = await ctx.readReceipt(operation);

  expect(receipt).toBe('Clear an item that is gone.');
});

test("it ignores a forget of another feature's item that the operation only cleans up, so the receipt says what was there", async () => {
  const ctx = await setupTest();
  const receipt = await ctx.readReceipt('garden.tidy');

  expect(receipt).toBe('Clear the spade.');
});

test('it ignores a forget that a port rolled back by declining, so the receipt is drawn once', async () => {
  const ctx = await setupTest();
  const receipt = await ctx.readReceipt('garden.try-forget');

  expect({ receipt, draws: ctx.draws.count }).toStrictEqual({
    receipt: 'Clear the spade.',
    draws: 1,
  });
});
