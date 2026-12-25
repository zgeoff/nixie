import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

async function setupTest() {
  const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const testHost = await startTestHost({
    features: [models.feature],
    services: [secrets.create({ alsoKnown: new Set() })],
  });

  await waitForQuiet();

  return {
    act: (operation: string, input: object) => testHost.capability().actByName(operation, input),
  };
}

test('it lists nothing until you set a model up for tasks', async () => {
  const ctx = await setupTest();
  const listed = await ctx.act('models.list-for-tasks', {});

  expect(listed).toHaveProperty('value', { models: [] });
});

test('it lists only the names and what each is for', async () => {
  const ctx = await setupTest();

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.act('models.choose', {
    taskModels: {
      swift: { choice, about: 'Quick summaries' },
      careful: { choice, about: 'Slow and thorough' },
    },
  });

  const listed = await ctx.act('models.list-for-tasks', {});

  expect(listed).toHaveProperty('value', {
    models: [
      { name: 'swift', about: 'Quick summaries' },
      { name: 'careful', about: 'Slow and thorough' },
    ],
  });
});
