import { expect, test } from 'bun:test';
import type { ContextQuery } from '@heynixie/agent';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { makeModelsContext } from './make-models-context.ts';

async function setupTest() {
  const models = createModels({
    providers: [buildTestProvider({ id: 'orchard' }), buildTestProvider({ id: 'meadow' })],
    warnDays: 3,
  });

  const testHost = await startTestHost({
    features: [models.feature],
    services: [secrets.create({ alsoKnown: new Set() })],
    startMs: Date.parse('2027-03-01T00:00:00Z'),
  });

  await waitForQuiet();

  const act = (operation: string, input: object) =>
    testHost.capability().actByName(operation, input);

  await act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'meadow', model: 'pear-1' },
  });

  const source = makeModelsContext({ ownerName: 'Wren' });

  return {
    act,
    read: (
      opening: ContextQuery['opening'],
      run: ContextQuery['act'] = (operation, input) =>
        testHost.capability().actByName(operation, z.looseObject({}).parse(input)),
    ) =>
      source(
        {
          threadID: 'thread-1',
          text: '',
          zone: 'UTC',
          epoch: 'epoch-1',
          given: [],
          givenItems: [],
          contextWindow: 100_000,
          model: 'pear-1',
          opening,
          changed: [],
          act: run,
        },
        new AbortController().signal,
      ),
  };
}

test('it tells the model that the key it runs on ends soon, once the warning time begins', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1', lastDay: '2027-03-04' });

  const blocks = await ctx.read('first');

  expect(blocks).toStrictEqual([
    {
      title: 'Status',
      text: 'The key of The orchard works until 2027-03-04. Connect a new one before then. The Models page, at /models, takes it. Tell Wren once, unprompted.',
      sources: [],
      isStatus: true,
    },
  ]);
});

test('it tells the model nothing of a key that is more than the warning time from its end, or that only tasks use', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1', lastDay: '2027-03-05' });
  await ctx.act('models.connect', { provider: 'meadow', key: 'key-2', lastDay: '2027-03-02' });

  const blocks = await ctx.read('first');

  expect(blocks).toStrictEqual([]);
});

test('it reads nothing while no transcript opens', async () => {
  const ctx = await setupTest();
  const blocks = await ctx.read(null, () => Promise.reject(new Error('it read')));

  expect(blocks).toStrictEqual([]);
});

test('it says so when the read did not run', async () => {
  const ctx = await setupTest();

  const reading = ctx.read('first', () =>
    Promise.resolve({ kind: 'diverged', operation: 'models.context', once: 'one' }),
  );

  await expect(reading).rejects.toThrow(/ended diverged/u);
});
