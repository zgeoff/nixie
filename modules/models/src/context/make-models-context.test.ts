import { expect, test } from 'bun:test';
import type { ContextQuery } from '@heynixie/agent';
import { startTestDistribution } from '@heynixie/test-distribution';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import { makeModelsContext } from './make-models-context.ts';

async function setupTest() {
  const ctx = await startTestDistribution(
    () => {
      const models = createModels({
        providers: [buildTestProvider({ id: 'orchard' }), buildTestProvider({ id: 'meadow' })],
        warnDays: 3,
      });

      return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
    },
    { startsAt: '2027-03-01T00:00:00Z' },
  );

  await ctx.owner.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    agentModels: {
      researcher: { choice: { provider: 'meadow', model: 'pear-1' }, about: 'For research.' },
    },
  });

  const source = makeModelsContext({ ownerName: 'Wren' });

  return {
    owner: ctx.owner,
    read: (
      opening: ContextQuery['opening'],
      run: ContextQuery['act'] = (operation, input) =>
        ctx.kernel.capability().actByName(operation, z.looseObject({}).parse(input)),
    ) =>
      source(
        {
          threadID: 'thread-1',
          text: '',
          zone: 'UTC',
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

  const connected = await ctx.owner.act('models.connect', {
    provider: 'orchard',
    key: 'garden-key-1',
    label: 'Pear trees',
    lastDay: '2027-03-04',
  });

  const connectionID = connected.connectionID;

  await ctx.owner.act('models.choose', {
    conversation: { connectionID, provider: 'orchard', model: 'pear-1' },
  });

  const blocks = await ctx.read('first');

  expect(blocks).toStrictEqual([
    {
      title: 'Status',
      text: 'The key of The orchard works until 2027-03-04. Connect a new one before then. Open Model providers at /model-providers to replace the key. Tell Wren once, unprompted.',
      isStatus: true,
    },
  ]);
});

test('it tells the model nothing of a key that is more than the warning time from its end, or that only another agent uses', async () => {
  const ctx = await setupTest();

  const connected = await ctx.owner.act('models.connect', {
    provider: 'orchard',
    key: 'garden-key-1',
    label: 'Pear trees',
    lastDay: '2027-03-05',
  });

  const connectionID = connected.connectionID;

  await ctx.owner.act('models.choose', {
    conversation: { connectionID, provider: 'orchard', model: 'pear-1' },
  });

  await ctx.owner.act('models.connect', {
    provider: 'meadow',
    key: 'garden-key-2',
    label: 'Wildflowers',
    lastDay: '2027-03-02',
  });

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
