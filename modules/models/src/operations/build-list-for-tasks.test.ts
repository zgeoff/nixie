import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

function setupTest() {
  return startTestDistribution(() => {
    const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

    return { features: [models.feature] as const };
  });
}

test('it lists nothing until you set a model up for tasks', async () => {
  const ctx = await setupTest();
  const listed = await ctx.owner.act('models.list-for-tasks', {});

  expect(listed).toStrictEqual({ models: [] });
});

test('it lists only the names and what each is for', async () => {
  const ctx = await setupTest();

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.owner.act('models.choose', {
    taskModels: {
      swift: { choice, about: 'Quick summaries' },
      careful: { choice, about: 'Slow and thorough' },
    },
  });

  const listed = await ctx.owner.act('models.list-for-tasks', {});

  expect(listed).toStrictEqual({
    models: [
      { name: 'swift', about: 'Quick summaries' },
      { name: 'careful', about: 'Slow and thorough' },
    ],
  });
});
