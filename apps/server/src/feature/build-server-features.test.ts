import { expect, onTestFinished, test } from 'bun:test';
import type { ActionConnector } from '@heynixie/connectors/connector';
import {
  phoneRecordTopics,
  phoneSendClaimsProjection,
  phoneTextsProjection,
} from '@heynixie/phone';
import { remindersProjections } from '@heynixie/reminders';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import { textSources } from '@heynixie/triggers/wake';
import {
  readWalletBodyFields,
  walletPurchasesProjection,
  walletRecordTopics,
} from '@heynixie/wallet';
import { planParts } from '../part/plan-parts';
import type { ServerPartValues } from '../part/server-part-values';
import { startPartGraph } from '../part/start-part-graph';
import { phoneFeature } from '../phone/phone-feature';
import { reminderFeature } from '../reminder/reminder-feature';
import { buildCleanup } from '../server/build-cleanup';
import { walletFeature } from '../wallet/wallet-feature';
import { buildFeature } from './build-feature';
import { buildServerFeatures } from './build-server-features';
import { serverFeatures } from './server-features';

function setupTest() {
  onTestFinished(() => {
    textSources.set([]);
  });

  const connector: ActionConnector = { run: () => Promise.reject(new Error('unused')) };

  return {
    connector,
    features: serverFeatures,
    phoneFeature,
    walletFeature,
    reminderFeature,
    cleanup: buildCleanup(),
    relatedMemory: { read: () => Promise.resolve([]), timeoutMs: 1, log: () => {} },
  };
}

test('it accepts phone texts when the phone is on', () => {
  const ctx = setupTest();

  textSources.set(ctx.features.collectBeforeLog(['phone']).textSources);

  expect(textSources.list()).toStrictEqual(['phone']);
});

test('it clears phone wake sources before reopening the log with the phone off', () => {
  const ctx = setupTest();

  textSources.set(ctx.features.collectBeforeLog(['phone']).textSources);
  textSources.set(ctx.features.collectBeforeLog([]).textSources);

  expect(textSources.list()).toStrictEqual([]);
});

test.each([
  { registered: true, enabled: true, names: ['garden.water'] },
  { registered: true, enabled: false, names: [] },
  { registered: false, enabled: true, names: [] },
])(
  'it publishes the tool and connector together with registered=$registered and enabled=$enabled',
  async (row) => {
    const ctx = setupTest();

    const garden = buildFeature(
      {
        id: 'devices',
        isEnabled: (config) => config.devices !== undefined,
        history: { projections: [] },
        start: () =>
          Promise.resolve(buildMockToolDefinition({ name: 'garden.water', execution: 'queued' })),
        contribute: (tool) => ({
          buildTools: () => ({ group: 'communications', availableToTasks: [tool] }),
          connectors: new Map([[tool.name, ctx.connector]]),
        }),
      },
      { needs: [], buildDependencies: () => [] },
    );

    const registrations = row.registered ? [garden] : [];
    const features = buildServerFeatures(registrations);

    const graph = startPartGraph<ServerPartValues>([features.live, ...features.parts], {
      features: row.enabled ? ['devices'] : [],
    });

    const live = await graph.waitFor('live_features');

    expect({
      tools: live
        .buildTools(ctx.relatedMemory)
        .flatMap((group) => group.availableToTasks.map((tool) => tool.name)),
      connectors: [...live.connectors.keys()],
    }).toStrictEqual({ tools: [...row.names], connectors: [...row.names] });
  },
);

test('it refuses a queued tool without its connector before listing tools', async () => {
  const ctx = setupTest();

  const garden = buildFeature(
    {
      id: 'devices',
      isEnabled: (config) => config.devices !== undefined,
      history: { projections: [] },
      start: () =>
        Promise.resolve(buildMockToolDefinition({ name: 'garden.water', execution: 'queued' })),
      contribute: (tool) => ({
        buildTools: () => ({ group: 'communications', availableToTasks: [tool] }),
      }),
    },
    { needs: [], buildDependencies: () => [] },
  );

  const features = buildServerFeatures([garden]);
  const graph = startPartGraph<ServerPartValues>([features.live, ...features.parts]);

  const live = await graph.waitFor('live_features');

  expect(() => live.buildTools(ctx.relatedMemory)).toThrowWithMessage(Error, /garden.water/u);
});

test('it rejects a duplicate projection before planning startup', () => {
  const ctx = setupTest();
  const duplicate = { ...ctx.walletFeature, history: ctx.reminderFeature.history };

  expect(() => buildServerFeatures([ctx.reminderFeature, duplicate])).toThrowWithMessage(
    Error,
    /duplicate projection/u,
  );
});

test('it does not bind one server to a connector from a different server', async () => {
  const ctx = setupTest();

  const features = buildServerFeatures([
    buildFeature(
      {
        id: 'devices',
        isEnabled: (config) => config.devices !== undefined,
        history: { projections: [] },
        start: () => Promise.resolve({ run: ctx.connector.run }),
        contribute: (connector) => ({ connectors: new Map([['garden.water', connector]]) }),
      },
      { needs: [], buildDependencies: () => [] },
    ),
  ]);

  const first = startPartGraph<ServerPartValues>([features.live, ...features.parts]);
  const second = startPartGraph<ServerPartValues>([features.live, ...features.parts]);

  const firstLive = await first.waitFor('live_features');
  const secondLive = await second.waitFor('live_features');

  expect(firstLive.connectors.get('garden.water')).not.toBe(
    secondLive.connectors.get('garden.water'),
  );
});

test('it rejects duplicate connectors and leaves both stops registered for the caller', async () => {
  const ctx = setupTest();
  const stopped: string[] = [];

  const features = buildServerFeatures(
    (['devices', 'search'] as const).map((id) =>
      buildFeature(
        {
          id,
          isEnabled: (config) => config[id] !== undefined,
          history: { projections: [] },
          start: async () => {
            await ctx.cleanup.defer(() => {
              stopped.push(id);
            });

            return ctx.connector;
          },
          contribute: (connector) => ({ connectors: new Map([['garden.water', connector]]) }),
        },
        { needs: [], buildDependencies: () => [] },
      ),
    ),
  );

  const graph = startPartGraph<ServerPartValues>([features.live, ...features.parts]);

  expect(graph.done).rejects.toThrowWithMessage(Error, /garden.water/u);

  await expect(graph.done).toReject();

  await ctx.cleanup.stop();

  expect(stopped).toStrictEqual(['search', 'devices']);
});

test('it keeps disabled features in replay and migration but leaves them out of live topics and startup', () => {
  const ctx = setupTest();
  const features = ctx.features;
  const plan = planParts([], [...features.parts, ...features.install, features.live]);

  expect({
    beforeActions: features.beforeActions,
    afterVault: features.afterVault,
    topics: features.collectTopics([]),
    planned: plan.parts.map((part) => part.name),
  }).toStrictEqual({
    beforeActions: [phoneTextsProjection, phoneSendClaimsProjection, ...remindersProjections],
    afterVault: [walletPurchasesProjection],
    topics: [],
    planned: ['reminder_moves', 'live_features'],
  });
});

test('it collects only the enabled topic maps in registration order', () => {
  const ctx = setupTest();

  expect(ctx.features.collectTopics(['wallet', 'phone'])).toStrictEqual([
    phoneRecordTopics,
    walletRecordTopics,
  ]);
});

test('it rejects a duplicate feature before starting any part', () => {
  const ctx = setupTest();

  expect(() => buildServerFeatures([ctx.phoneFeature, ctx.phoneFeature])).toThrowWithMessage(
    Error,
    /phone/u,
  );
});

test('it contributes the wallet card reader only with wallet enabled', () => {
  const ctx = setupTest();

  expect([
    ctx.features.collectBeforeLog(['wallet']).bodyFieldReaders,
    ctx.features.collectBeforeLog([]).bodyFieldReaders,
  ]).toStrictEqual([[readWalletBodyFields], []]);
});

test('it only makes trigger sources wait for installation steps that ask for it', () => {
  const ctx = setupTest();

  const extra = {
    ...ctx.phoneFeature,
    install: [
      { name: 'heartbeat', needs: [], beforeTriggers: false, start: () => Promise.resolve() },
    ] as const,
  };

  const features = buildServerFeatures([extra, ctx.reminderFeature]);

  expect(features.beforeTriggers).toStrictEqual(['reminder_moves']);
});
