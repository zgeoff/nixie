import { expect, mock, onTestFinished, test } from 'bun:test';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import type { Logger } from '@heynixie/logger';
import { startTestModelGateway } from '@heynixie/model-gateway/test-utils';
import { createPlanLoginsHolder } from '@heynixie/models';
import { buildMockModelsConfig, buildStubModelMeter } from '@heynixie/models/test-utils';
import { checkSpendStart } from '@heynixie/spend';
import { createSpendGateway } from '@heynixie/spend-model-gateway';
import { startScriptedModel } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { startSpendChecks } from './start-spend-checks';

function setupTest() {
  return {
    startSpendGateway: async () => {
      const model = startScriptedModel();

      onTestFinished(() => model.stop());

      const gateway = await startTestModelGateway({
        upstreamURL: model.url,
        periods: {
          zone: 'Europe/London',
          countBySandbox: true,
        },
      });

      const spend = createSpendGateway({
        url: gateway.control.url,
        fetch: makeKeyedFetch('authorization', `Bearer ${gateway.control.token}`),
      });

      const options = {
        gateway: spend,
        planLogins: createPlanLoginsHolder(),
        defaultZone: 'Europe/London',
        credentialCount: 0,
        pathProfileIDs: [],
        log: () => {},
      };

      return { spend, options };
    },
  };
}

test('it calls no gateway when the config sets no spendStop', async () => {
  const log = mock<Logger>(() => {});

  const result = await startSpendChecks({
    spend: null,
    config: { models: buildMockModelsConfig(), time: { default_zone: 'UTC' } },
    secrets: { modelCredentialCount: 1 },
    log,
  });

  expect([result, log.mock.calls]).toStrictEqual(['off', []]);
});

test('it refuses to start with a model credential in the secrets file', async () => {
  const gateway = buildStubModelMeter();

  const started = startSpendChecks({
    spend: {
      control: 'http://127.0.0.1:8790',
      modelURL: 'http://127.0.0.1:8789',
      gateway,
      planLogins: createPlanLoginsHolder(),
      display: null,
    },
    config: { models: buildMockModelsConfig(), time: { default_zone: 'UTC' } },
    secrets: { modelCredentialCount: 1 },
    log: () => {},
  });

  await expect(started).rejects.toThrow(/model_credentials/u);
});

test('it refuses to start when a profile base URL has a path', async () => {
  const gateway = buildStubModelMeter();
  const models = buildMockModelsConfig();
  const [id, profile] = Object.entries(models.profiles)[0] ?? [];

  invariant(id !== undefined && profile !== undefined);

  const started = startSpendChecks({
    spend: {
      control: 'http://127.0.0.1:8790',
      modelURL: 'http://127.0.0.1:8789',
      gateway,
      planLogins: createPlanLoginsHolder(),
      display: null,
    },
    config: {
      models: {
        ...models,
        profiles: {
          ...models.profiles,
          [id]: { ...profile, baseURL: 'https://models.example.test/anthropic' },
        },
      },
      time: { default_zone: 'UTC' },
    },
    secrets: { modelCredentialCount: 0 },
    log: () => {},
  });

  await expect(started).rejects.toThrow(new RegExp(`fix ${id}`, 'u'));
});

test('it says the gateway answered when it answers', async () => {
  const gateway = buildStubModelMeter();

  const result = await startSpendChecks({
    spend: {
      control: 'http://127.0.0.1:8790',
      modelURL: 'http://127.0.0.1:8789',
      gateway,
      planLogins: createPlanLoginsHolder(),
      display: null,
    },
    config: { models: buildMockModelsConfig(), time: { default_zone: 'UTC' } },
    secrets: { modelCredentialCount: 0 },
    log: () => {},
  });

  expect(result).toBe('answered');
});

test('it says the gateway did not answer when it gives no status', async () => {
  const gateway = buildStubModelMeter();

  gateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const result = await startSpendChecks({
    spend: {
      control: 'http://127.0.0.1:8790',
      modelURL: 'http://127.0.0.1:8789',
      gateway,
      planLogins: createPlanLoginsHolder(),
      display: null,
    },
    config: { models: buildMockModelsConfig(), time: { default_zone: 'UTC' } },
    secrets: { modelCredentialCount: 0 },
    log: () => {},
  });

  expect(result).toBe('unanswered');
});

test('it finds a gateway in the default zone, which holds a limit for its route', async () => {
  const base = setupTest();

  const ctx = await base.startSpendGateway();
  const result = await checkSpendStart(ctx.options);
  const status = await ctx.spend.readStatus();

  invariant(status.kind === 'ok');

  expect([result, status.value.routes['scripted']?.day.limit]).toStrictEqual(['answered', 100]);
});

test('it refuses to start when the gateway counts its periods in another zone', async () => {
  const base = setupTest();

  const ctx = await base.startSpendGateway();

  const started = checkSpendStart({ ...ctx.options, defaultZone: 'Australia/Sydney' });

  await expect(started).rejects.toThrow(/Europe\/London.*Australia\/Sydney/u);
});
