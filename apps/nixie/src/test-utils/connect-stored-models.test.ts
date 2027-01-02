import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { stopTestNixie } from '../start/test-utils/stop-test-nixie.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { connectStoredModels } from './connect-stored-models.ts';
import { createTestStack } from './create-test-stack.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const store = await writeInstalledStore(createTempDir('connected').path);

  return {
    store,
    readModels: async () => {
      const started = await startInlineNixie(
        { ...store, homeZone: 'UTC' },
        {
          clock: buildJourneyClock(Date.now()),
          ids: systemIDs,
          log: () => {},
          model: {
            ...buildScriptedModels(),
            harness: () => ({
              stream: () => {
                throw new Error('the test asks no model');
              },
            }),
          },
        },
      );

      invariant(started.kind === 'started', 'the store starts');

      stack.defer(() => stopTestNixie(started.nixie));

      const read = await started.nixie.you.act('models.read', {});

      invariant(read.kind === 'done', 'the models can be read');

      return read.value;
    },
  };
}

test('it connects each provider once, and runs the conversation on the chosen model', async () => {
  const ctx = await setupTest();

  await connectStoredModels(ctx.store, buildScriptedModels(), Date.now());
  await connectStoredModels(ctx.store, buildScriptedModels(), Date.now());

  const models = await ctx.readModels();

  expect({
    accounts: models.connections.map((account) => [account.provider, account.permissions]),
    conversation: models.conversation,
  }).toStrictEqual({
    accounts: [
      ['home', ['activity', 'call-summary', 'conversation']],
      ['shed', ['activity', 'call-summary', 'conversation']],
    ],
    conversation: {
      choice: {
        connectionID: expect.any(String),
        provider: 'home',
        model: 'orchard-large',
        effort: 'medium',
      },
      waiting: null,
    },
  });
});
