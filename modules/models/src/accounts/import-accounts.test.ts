import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { PROVIDERS_PROJECTION } from '../providers/providers-projection.ts';
import { MODELS_MIGRATIONS } from '../schema/models-migrations.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import { SIGN_INS_PROJECTION } from '../sign-in/sign-ins-projection.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import type { ModelsTables } from '../types.ts';

async function setupTest(origin = 'https://fern.test') {
  const provider = buildTestProvider({ id: 'fern' });

  invariant(provider.connect.kind === 'paste');

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: {
      provider: { shortIDPrefix: 'prv', forget: 'never' },
      settings: { shortIDPrefix: 'mdl', forget: 'plain' },
      'sign-in': { shortIDPrefix: 'msi', forget: 'never' },
    },
    migrations: MODELS_MIGRATIONS.slice(0, -1),
    uses: { key: secrets.use({ type: provider.id, sites: provider.connect.sites }) },
  });

  const feature = kit.feature({
    operations: {
      'models.connect': kit.operation({
        description: 'Keep the earlier model connection.',
        input: z.strictObject({}),
        output: z.null(),
        describe: () => ({ sentence: 'Connect', fields: [] }),
        impact: () => ({
          changesData: true,
          widensAccess: true,
          undoable: false,
          destinations: [],
          contacts: [origin],
        }),
        apply: async (tx) => {
          await seed(tx.wired, tx.action.id);

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection(PROVIDERS_PROJECTION),
      kit.projection(SIGN_INS_PROJECTION),
      kit.projection(modelsSettings.projection),
    ],
  });

  const create = () => {
    const models = createModels({ providers: [provider] });

    return {
      models,
      feature: models.withInspection(EMPTY_MODEL_INSPECTION),
      service: secrets.create({ alsoKnown: new Set() }),
    };
  };

  let next: ReturnType<typeof create> | undefined;

  const previous = await startTestHost({
    features: [feature],
    services: [secrets.create({ alsoKnown: new Set() })],
    upgrade: async (wired, _expire, checks) => {
      await next?.models.importText(wired, (id, place) => checks(id, 'models.connect', place));
    },
  });

  const seed = kit.port(async (tx, actionID: string) => {
    const key = 'mint-orchid-flower';

    await kit.uses.key.put(tx, { label: 'a pasted key', value: key });

    await tx.append({
      kind: 'models.connected',
      subject: tx.newSubject('models.provider'),
      clear: {
        provider: 'fern',
        by: 'you',
        actionID,
        fingerprint: tx.fingerprint(key).slice(0, 8),
      },
    });

    const choice = { provider: 'fern', model: 'pear-1', effort: 'medium' };

    await modelsSettings.change(tx, {
      choices: {
        conversation: choice,
        small: null,
        agentModels: { rush: { choice, about: 'Fast' } },
      },
    });
  });

  return {
    writeLegacy: async () => {
      const saved = await previous.capability().act('models.connect', {});

      invariant(saved.kind === 'done', saved.kind);
    },
    upgrade: async () => {
      const built = create();

      next = built;

      const upgraded = await previous.restart([built.feature], [built.service]);
      const read = await upgraded.capability().actByName('models.read', {});

      invariant(read.kind === 'done');

      await seedStaleProjections(upgraded.store);

      const fresh = create();

      next = fresh;

      const rebuilt = await upgraded.restart([fresh.feature], [fresh.service]);
      const result = await rebuilt.capability().actByName('models.read', {});

      invariant(result.kind === 'done');

      const schema = built.feature.operations['models.read'].output;

      return {
        before: schema.parse(read.value),
        after: schema.parse(result.value),
        readPending: () =>
          rebuilt.host.readPorts((wired) =>
            fresh.models.readModel(wired, {
              role: 'conversation',
              inTurn: { provider: 'fern', model: 'pear-1', effort: 'medium' },
            }),
          ),
        permission: (operation: 'models.allow' | 'models.revoke', connectionID: string) =>
          rebuilt.capability().actByName(operation, { connectionID, purpose: 'conversation' }),
      };
    },
  };
}

test('it keeps a legacy account disabled if the earlier action approved a different destination', async () => {
  const ctx = await setupTest('https://woodland.test');

  await ctx.writeLegacy();

  const rebuilt = await ctx.upgrade();

  const [account] = rebuilt.after.connections;

  invariant(account !== undefined);

  expect({
    permissions: account.permissions,
    chosen: rebuilt.after.conversation.choice?.connectionID,
    waiting: rebuilt.after.conversation.waiting,
  }).toStrictEqual({
    permissions: [],
    chosen: account.connectionID,
    waiting: expect.stringContaining('Allow'),
  });

  const approved = await rebuilt.permission('models.allow', account.connectionID);

  expect(approved.kind).toBe('done');
});

test('it resumes an earlier turn only with the imported permission that covered it', async () => {
  const ctx = await setupTest();

  await ctx.writeLegacy();

  const result = await ctx.upgrade();

  const connectionID = result.after.connections[0]?.connectionID;

  invariant(connectionID !== undefined);

  const active = await result.readPending();

  expect(active).toMatchObject({
    kind: 'ready',
    choice: { connectionID, grantID: expect.any(String) },
  });

  await result.permission('models.revoke', connectionID);
  await result.permission('models.allow', connectionID);

  const next = await result.readPending();

  expect(next).toMatchObject({
    kind: 'waiting',
    requiresNewTurn: true,
    text: expect.stringContaining('Interrupt'),
  });
});

test('it binds old choices once and preserves the original permissions through replay', async () => {
  const ctx = await setupTest();

  await ctx.writeLegacy();

  const results = await ctx.upgrade();

  const before = results.before;
  const after = results.after;
  const connectionID = before.connections[0]?.connectionID;

  expect(after).toStrictEqual(before);

  expect({
    accounts: after.connections.map((item) => [item.connectionID, item.permissions]),
    conversation: after.conversation,
    small: after.small,
    named: after.agentModels['rush']?.choice.connectionID,
  }).toStrictEqual({
    accounts: [[expect.any(String), ['activity', 'call-summary', 'conversation']]],
    conversation: {
      choice: { provider: 'fern', model: 'pear-1', effort: 'medium', connectionID },
      waiting: null,
    },
    small: null,
    named: connectionID,
  });
});
