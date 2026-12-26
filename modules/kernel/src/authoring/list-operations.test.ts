import { expect, test } from 'bun:test';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildMarket } from '../test-utils/build-market.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { done } from './done.ts';
import { listOperations } from './list-operations.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const plant = kit.operation({
    description: 'Plants a bed.',
    content: ['name'],
    effects: ['garden.plant', 'garden.water'],
    input: z.object({ name: z.string() }),
    output: z.null(),
    impact: () => impact,
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    apply: () => done(null),
  });

  const garden = kit.feature({ operations: { 'garden.plant': plant } });
  const shedKit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const lock = shedKit.operation({
    description: 'Locks the shed.',
    input: z.object({}),
    output: z.null(),
    impact: () => impact,
    describe: () => ({ sentence: 'Lock the shed.', fields: [] }),
    apply: () => done(null),
  });

  const shed = buildTestService({
    key: 'shed',
    owner: shedKit.feature({ operations: { 'shed.lock': lock } }),
  }).service;

  const market = buildMarket();

  const testHost = await startTestHost({ features: [garden, market], services: [shed] });

  return {
    garden,
    market,
    shed,
    openStall: (name: string, words: readonly string[]) =>
      testHost.capability().actByName('market.open', { name, words }),
    readListed: async () => {
      const offered = await testHost.host.readPorts((wired) =>
        testHost.capability().listOffered(wired),
      );

      return offered.map((listing) => ({
        operation: listing.operation,
        effects: listing.effects,
        content: listing.content,
      }));
    },
  };
}

test("#listOperations lists each service's, feature's and brought feature's operation with its effects and content, then the kernel's", async () => {
  const ctx = await setupTest();

  await ctx.openStall('bakery', ['greet']);

  const listed = listOperations([ctx.garden, ctx.market], [ctx.shed]);

  expect(listed.filter((entry) => !entry.operation.startsWith('kernel.'))).toStrictEqual([
    { operation: 'shed.lock', effects: ['shed.lock'], content: null },
    {
      operation: 'garden.plant',
      effects: ['garden.plant', 'garden.water'],
      content: ['name'],
    },
    { operation: 'market.open', effects: ['market.open'], content: null },
    { operation: 'market.close', effects: ['market.close'], content: null },
    { operation: 'bakery.greet', effects: ['bakery.greet'], content: null },
  ]);
});

test("#listOperations lists what a started host lists for every operation, the kernel's included", async () => {
  const ctx = await setupTest();

  await ctx.openStall('bakery', ['greet']);

  const listed = listOperations([ctx.garden, ctx.market], [ctx.shed]);

  const offered = await ctx.readListed();

  expect(listed).toIncludeSameMembers(offered);
});
