import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest() {
  const provider = buildTestProvider({ id: 'fern' });

  invariant(provider.connect.kind === 'paste');

  const sites = provider.connect.sites;

  // Stores events as an earlier release left them, before this one replays them.
  const kit = defineFeature<object>()({
    name: 'models',
    subjects: {
      connection: { shortIDPrefix: 'mcn', forget: 'never' },
      permission: { shortIDPrefix: 'mgr', forget: 'never' },
      import: { shortIDPrefix: 'mup', forget: 'never' },
      settings: { shortIDPrefix: 'mdl', forget: 'plain' },
    },
    migrations: [],
    uses: { key: secrets.use({ type: 'fern', sites }) },
  });

  const earlier = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'earlier',
        version: 1,
        kinds: [
          'models.account-created',
          'models.account-activated',
          'models.use-allowed',
          'models.account-imported',
          'models.settings-changed',
        ],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const host = await startTestHost({
    features: [earlier],
    services: [secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() })],
  });

  return {
    // An imported account, the uses it came with, and the choices that were bound to it.
    writeImported: (purposes: readonly string[], choices: JsonObject) =>
      host.write(earlier, async (tx) => {
        const kept = await kit.uses.key.put(tx, {
          label: 'a pasted key',
          value: 'mint-orchid-flower',
        });

        const subject = { type: 'models.connection', id: 'connection-1' } as const;

        await tx.append({
          kind: 'models.account-created',
          subject,
          clear: { provider: 'fern' },
          payload: { label: 'The fern · Text' },
        });

        await tx.append({
          kind: 'models.account-activated',
          subject,
          clear: {
            ref: kept.ref,
            revision: 1,
            actionID: 'action-1',
            lastDay: null,
            fingerprint: 'a1b2c3d4',
            refusedAtMs: null,
          },
          payload: { account: 'fern@garden.test' },
        });

        for (const purpose of purposes) {
          await tx.append({
            kind: 'models.use-allowed',
            subject: tx.newSubject('models.permission'),
            clear: {
              connectionID: subject.id,
              purpose,
              actionID: 'action-1',
              importedEventID: 'event-1',
            },
            payload: {
              sites: {
                origins: ['https://fern.test'],
                methods: ['POST'],
                placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
              },
            },
          });
        }

        await tx.append({
          kind: 'models.account-imported',
          subject: tx.newSubject('models.import'),
          clear: { slot: 'text/fern', subjectID: 'provider-1', connectionID: subject.id },
        });

        await tx.append({
          kind: 'models.settings-changed',
          subject: tx.newSubject('models.settings'),
          clear: { settings: { version: 1, keys: ['choices'] } },
          payload: { values: { choices } },
        });
      }),
    replay: async () => {
      const models = createModels({ providers: [provider] });
      const feature = models.withInspection(EMPTY_MODEL_INSPECTION);

      const replayed = await host.restart(
        [feature],
        [secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() })],
      );

      return {
        allow: () =>
          replayed.capability().actByName('models.allow', {
            connectionID: 'connection-1',
            purpose: 'conversation',
          }),
        read: async () => {
          const read = await replayed.capability().actByName('models.read', {});

          invariant(read.kind === 'done', read.kind);

          return feature.operations['models.read'].output.parse(read.value);
        },
      };
    },
  };
}

test('it reads an imported account with the uses and the saved choices it came with', async () => {
  const ctx = await setupTest();

  const choice = {
    provider: 'fern',
    model: 'pear-1',
    effort: 'medium',
    connectionID: 'connection-1',
  };

  await ctx.writeImported(['conversation', 'activity', 'call-summary'], {
    conversation: choice,
    small: null,
    agentModels: { rush: { choice, about: 'Fast' } },
  });

  const replayed = await ctx.replay();
  const read = await replayed.read();

  expect({
    accounts: read.connections,
    conversation: read.conversation,
    small: read.small,
    named: read.agentModels['rush']?.choice,
  }).toStrictEqual({
    accounts: [
      expect.objectContaining({
        connectionID: 'connection-1',
        provider: 'fern',
        label: 'The fern · Text',
        account: 'fern@garden.test',
        revision: 1,
        fingerprint: 'a1b2c3d4',
        permissions: ['activity', 'call-summary', 'conversation'],
      }),
    ],
    conversation: { choice, waiting: null },
    small: null,
    named: choice,
  });
});

test('it keeps an account imported with no permission off until you allow its use', async () => {
  const ctx = await setupTest();

  const choice = {
    provider: 'fern',
    model: 'pear-1',
    effort: 'medium',
    connectionID: 'connection-1',
  };

  await ctx.writeImported([], { conversation: choice, small: null, agentModels: {} });

  const replayed = await ctx.replay();
  const before = await replayed.read();

  await replayed.allow();

  const after = await replayed.read();

  expect(
    [before, after].map((read) => ({
      permissions: read.connections[0]?.permissions,
      conversation: read.conversation,
    })),
  ).toStrictEqual([
    { permissions: [], conversation: { choice, waiting: expect.stringContaining('Allow') } },
    { permissions: ['conversation'], conversation: { choice, waiting: null } },
  ]);
});
