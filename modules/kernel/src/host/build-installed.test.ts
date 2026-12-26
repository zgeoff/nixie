import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildMarket } from '../test-utils/build-market.ts';
import { buildSubjectsService } from '../test-utils/build-subjects-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Installed } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const sow = kit.operation({
    description: 'Sows a bed.',
    input: z.object({ crop: z.string() }),
    content: ['crop'],
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Sow a bed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const garden = kit.feature({ operations: { 'garden.sow': sow } });
  const seen: Installed[] = [];

  const testHost = await startTestHost({
    features: [garden, buildMarket()],
    services: [buildSubjectsService('tasks', ['job'])],
    policy: (wired) => {
      seen.push(wired.readInstalled());

      return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
    },
  });

  const you = testHost.capability();

  return {
    ...testHost,
    you,
    readSeen: async () => {
      await you.act('garden.sow', { crop: 'peas' });

      const latest = seen.at(-1);

      invariant(latest !== undefined, 'the policy judged the action');

      return latest;
    },
  };
}

test('it gives the policy each operation as its listing', async () => {
  const ctx = await setupTest();
  const installed = await ctx.readSeen();

  expect(installed.operations.find((listed) => listed.operation === 'garden.sow')).toStrictEqual({
    operation: 'garden.sow',
    group: { name: 'garden', about: null },
    toolName: 'garden_sow',
    description: 'Sows a bed.',
    isFromOutside: false,
    input: expect.objectContaining({ type: 'object' }),
    output: expect.objectContaining({ type: 'null' }),
    refusal: null,
    effects: ['garden.sow'],
    content: ['crop'],
    pins: {},
    keepsResult: true,
  });
});

test('it names what brought an operation that arrived while nixie runs', async () => {
  const ctx = await setupTest();

  await ctx.you.act('market.open', { name: 'bakery', words: ['greet'] });

  const installed = await ctx.readSeen();

  expect(
    installed.operations.find((listed) => listed.operation === 'bakery.greet')?.broughtBy,
  ).toBe('market');
});

test("it lists the kernel's operations, and the subject types of the kernel, a feature and a service", async () => {
  const ctx = await setupTest();
  const installed = await ctx.readSeen();

  expect([
    installed.operations.some((listed) => listed.operation === 'kernel.answer'),
    [...installed.subjectTypes],
  ]).toStrictEqual([
    true,
    expect.arrayContaining(['kernel.action', 'garden.bed', 'market.stall', 'tasks.job']),
  ]);
});
