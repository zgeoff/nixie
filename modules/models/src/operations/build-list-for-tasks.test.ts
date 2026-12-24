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

test('it lists only the names, what each is for and which ask first', async () => {
  const ctx = await setupTest();

  const choice = { provider: 'orchard', model: 'pear-1' };

  const none = await ctx.act('models.list-for-tasks', {});

  await ctx.act('models.choose', {
    taskModels: {
      swift: { choice, about: 'Quick summaries' },
      careful: { choice, about: 'Slow and thorough', asksFirst: true },
    },
  });

  const some = await ctx.act('models.list-for-tasks', {});

  expect([none, some]).toMatchObject([
    { kind: 'done', value: { models: [] } },
    {
      kind: 'done',
      value: {
        models: [
          { name: 'swift', about: 'Quick summaries', asksFirst: false },
          { name: 'careful', about: 'Slow and thorough', asksFirst: true },
        ],
      },
    },
  ]);
});
