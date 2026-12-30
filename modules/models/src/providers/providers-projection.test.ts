import { expect, test } from 'bun:test';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { seedHistory, seedStaleProjections } from '@heynixie/events/test-utils';
import type { NetworkPass } from '@heynixie/kernel';
import { createNetworkPass, createTestIDs, startTestHost } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { isRecord } from '@zgeoff/std';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { PROVIDER_SUBJECT_TYPE } from '../constants.ts';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import { writeProviderEvent } from './write-provider-event.ts';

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
  const ids = createTestIDs();

  let host = await startTestHost({
    features: [built.feature],
    services: [built.service],
    ids,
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
    feature: built.feature,
    ids,
    sent,
    act: (operation: string, input: object) => host.capability().actByName(operation, input),
    readProvider: () =>
      host.read(built.feature, (tx) =>
        tx.db
          .selectFrom('models_providers')
          .select(['action_id', 'fingerprint', 'origin'])
          .select([sql`connected_by`.as('connected_by'), sql`taken_digest`.as('taken_digest')])
          .where('provider', '=', provider)
          .executeTakeFirstOrThrow(),
      ),
    restart: async () => {
      built = createParts();

      host = await host.restart([built.feature], [built.service]);

      return host;
    },
    send: async () => {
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
        `${model.reaches[0]?.origin ?? ''}/v1`,
        { method: 'POST' },
      );
    },
  };
}

test('it keeps the imported key and its history while clearing retired provider fields on rebuild', async () => {
  const provider = 'openai-key';

  const ctx = await setupTest(provider);

  await ctx.act('models.connect', { provider, key: 'file-key' });

  await ctx.act('models.choose', {
    conversation: { provider, model: 'pear-1' },
  });

  await ctx.host.write(ctx.feature, async (tx) => {
    await writeProviderEvent(tx, {
      kind: 'models.connected',
      clear: {
        provider,
        by: 'deployment',
        actionID: null,
        fingerprint: '0a1b2c3d',
        origin: 'https://openai-key.test',
      },
    });
  });

  // The test host opens the store with this key on every restart.
  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1));

  await ctx.host.store.withWriteTransaction(async (tx) => {
    const updated = await sql`
      update models_providers
      set connected_by = 'deployment', taken_digest = 'digest-1'
      where provider = ${provider}
      returning subject_id
    `.execute(EVENTS_OWNER.toTables(tx));

    const [row] = updated.rows;

    invariant(
      isRecord(row) && typeof row['subject_id'] === 'string',
      'the imported provider has a subject',
    );

    await seedHistory(tx, { keyRing, ids: ctx.ids }, [
      {
        eventID: ctx.ids.uuid(),
        atMs: ctx.host.clock.now(),
        actorID: 'owner',
        kind: 'models.key-taken',
        subject: { type: PROVIDER_SUBJECT_TYPE, id: row['subject_id'] },
        clear: { provider, digest: 'digest-1' },
        content: { kind: 'present', payload: {} },
      },
    ]);
  });

  await seedStaleProjections(ctx.host.store, { owner: 'models', name: 'providers' });

  const beforeRebuild = await ctx.readProvider();
  const rebuilt = await ctx.restart();
  const afterRebuild = await ctx.readProvider();

  await ctx.send();
  await ctx.act('models.connect', { provider, key: 'pasted-key' });
  await ctx.send();

  expect({
    beforeRebuild,
    afterRebuild,
    keptHistory: await rebuilt.readKindPayloads('models.key-taken'),
    sent: ctx.sent,
  }).toStrictEqual({
    beforeRebuild: {
      action_id: null,
      fingerprint: '0a1b2c3d',
      origin: 'https://openai-key.test',
      connected_by: 'deployment',
      taken_digest: 'digest-1',
    },
    afterRebuild: {
      action_id: null,
      fingerprint: '0a1b2c3d',
      origin: 'https://openai-key.test',
      connected_by: null,
      taken_digest: null,
    },
    keptHistory: [{ kind: 'present', payload: {} }],
    sent: [
      { url: 'https://openai-key.test/v1', authorization: 'Bearer file-key' },
      { url: 'https://openai-key.test/v1', authorization: 'Bearer pasted-key' },
    ],
  });
});
