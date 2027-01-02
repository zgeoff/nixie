import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { NetworkPass } from '@heynixie/kernel';
import { createNetworkPass, startTestHost } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import { parseProviderClear } from './parse-provider-clear.ts';

async function setupTest(provider: string) {
  const options = { providers: [buildTestProvider({ id: provider })] };

  const createParts = () => {
    const models = createModels(options);

    return {
      models,
      feature: models.withInspection(EMPTY_MODEL_INSPECTION),
      service: secrets.create({ alsoKnown: new Set() }),
    };
  };

  let built = createParts();

  let host = await startTestHost({
    features: [built.feature],
    services: [built.service],
  });

  const sent: { url: string; authorization: string | null }[] = [];

  const network = {
    localOrigins: new Set<string>(),
    fetch: (_pass: NetworkPass, url: string, init: RequestInit = {}) => {
      sent.push({ url, authorization: new Headers(init.headers).get('authorization') });

      return Promise.resolve(new Response('fine'));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  return {
    host,
    sent,
    act: (operation: string, input: object) => host.capability().actByName(operation, input),
    readProvider: () =>
      host.read(built.feature, (tx) =>
        tx.db
          .selectFrom('models_connections')
          .select(['action_id', 'fingerprint'])
          .where('provider', '=', provider)
          .executeTakeFirstOrThrow(),
      ),
    restart: async () => {
      built = createParts();

      host = await host.restart([built.feature], [built.service]);
    },
    send: async (destination: string, method = 'POST') => {
      const model = await host.host.writePorts((wired) =>
        built.models.readModel(wired, { role: 'conversation' }),
      );

      invariant(model?.kind === 'ready', 'the provider has a usable key');

      const sealing = withSecrets(network, built.service.unsealing);

      const places = model.reaches.map((reach) => ({
        origin: reach.origin,
        within: reach.within ?? null,
      }));

      const opened = createNetworkPass(places, new AbortController().signal);

      await model.send(
        {
          fetch: (url, init) => sealing.fetch(opened.pass, url, init),
          connect: (url) => sealing.connect(opened.pass, url),
        },
        destination,
        { method },
      );
    },
  };
}

test('it rebuilds a connected provider and sends its credential only to its allowed destination', async () => {
  const provider = 'orchard-model';
  const url = 'https://orchard-model.test/v1';

  const ctx = await setupTest(provider);

  const connected = await ctx.host
    .capability()
    .act('models.connect', { provider, label: 'Cherries', key: 'orchard-provider-key' });

  invariant(connected.kind === 'done');

  const connectionID = connected.value.connectionID;

  await ctx.act('models.allow', { connectionID, purpose: 'conversation' });

  await ctx.act('models.choose', {
    conversation: { provider, connectionID, model: 'pear-1' },
  });

  invariant(connected.kind === 'done', 'the provider connected');

  const beforeRebuild = await ctx.readProvider();

  await seedStaleProjections(ctx.host.store, { owner: 'models', name: 'connections' });

  await ctx.restart();

  const afterRebuild = await ctx.readProvider();
  const outside = await toSettledResult(ctx.send('https://other-orchard.test/v1'));
  const wrongMethod = await toSettledResult(ctx.send(url, 'GET'));

  const diagnostics = [outside, wrongMethod].map((result) =>
    result.status === 'rejected' ? String(result.reason) : '',
  );

  await ctx.send(url);

  expect(beforeRebuild).toStrictEqual({
    action_id: connected.actionID,
    fingerprint: expect.stringMatching(/^[a-f0-9]{8}$/u),
  });

  expect(afterRebuild).toStrictEqual(beforeRebuild);
  expect([outside.status, wrongMethod.status]).toStrictEqual(['rejected', 'rejected']);
  expect(JSON.stringify({ connected, diagnostics })).not.toContain('orchard-provider-key');
  expect(ctx.sent).toStrictEqual([{ url, authorization: 'Bearer orchard-provider-key' }]);
});

test.each([
  { reason: 'no authorizing action', fields: { by: 'you' } },
  { reason: 'another actor', fields: { by: 'agent', actionID: 'action-1' } },
  {
    reason: 'its own destination',
    fields: { by: 'you', actionID: 'action-1', origin: 'https://another-model.test' },
  },
])('it refuses a provider connection with $reason', (row) => {
  expect(() =>
    parseProviderClear('models.connected', {
      provider: 'orchard-model',
      fingerprint: '00000000',
      ...row.fields,
    }),
  ).toThrow();
});
