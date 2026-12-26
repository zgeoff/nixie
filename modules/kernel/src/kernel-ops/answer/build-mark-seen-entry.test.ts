import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { QuestionID, Ruling } from '../../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed.',
    input: z.object({ seeds: z.string() }),
    output: z.object({ seeds: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant ${input.seeds}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ seeds: input.seeds })),
  });

  const garden = kit.feature({ operations: { 'garden.plant': plant } });

  const testHost = await startTestHost({
    features: [garden],
    startMs: 1_000_000,
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.operation === 'garden.plant' && input.check.kind === 'new'
          ? { kind: 'ask', reason: { text: 'ask before planting', credits: [] } }
          : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const view = testHost.capability(undefined, { inspection: true });

  return {
    clock: testHost.clock,
    askToPlant: async () => {
      const asked = await testHost.capability().act('garden.plant', { seeds: 'carrots' });

      invariant(asked.kind === 'asked', 'the policy asks before planting');

      return asked;
    },
    markSeen: (questionID: QuestionID) => view.act('kernel.mark-seen', { questionID }),
    readSeenEvents: () => testHost.readKindPayloads('kernel.question-seen'),
    readActivity: async () => {
      const page = await view.act('kernel.activity', {});

      invariant(page.kind === 'done', 'the owner may read activity');

      return page.value.records.map((record) => record.operation);
    },
  };
}

test('it keeps only the first time a card was seen', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  await ctx.markSeen(asked.questionID);

  ctx.clock.advance(5000);

  await ctx.markSeen(asked.questionID);

  const seen = await ctx.readSeenEvents();

  expect(seen).toHaveLength(1);
});

test('it leaves a mark from a client out of activity', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  await ctx.markSeen(asked.questionID);

  const activity = await ctx.readActivity();

  expect(activity).toStrictEqual(['garden.plant']);
});
