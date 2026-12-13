import { expect, test } from 'bun:test';
import { deploymentConfigSchema } from './deployment-config-schema';

function setupTest() {
  const prices = { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 };

  const profiles = {
    'chat-direct': {
      harness: 'agent-sdk',
      base_url: 'https://api.anthropic.com',
      credential: 'deployment:anthropic',
      auth_header: 'x-api-key',
      model: 'claude-test-1',
      effort: 'medium',
    },
    'loop-plan': {
      harness: 'loop',
      api: 'openai-responses',
      context_window: 200_000,
      base_url: 'https://chatgpt.com',
      credential: 'deployment:loop-plan',
      model: 'model-o',
      effort: 'low',
      plan_login: true,
    },
  };

  const buildConfig = (
    extra: Record<string, unknown>,
    chosen: Record<string, unknown>,
    taskProfile: Record<string, unknown> = {},
  ) => ({
    models: {
      profiles: {
        'chat-direct': { ...profiles['chat-direct'], ...chosen },
        'loop-plan': { ...profiles['loop-plan'], ...chosen, ...taskProfile },
      },
      roles: { conversation: 'chat-direct', task: 'loop-plan' },
    },
    imp: { url: 'http://127.0.0.1:7070', host_addresses: ['192.0.2.10/32'] },
    definitions: { source: { kind: 'path', path: '/etc/nixie/definitions' } },
    ...extra,
  });

  return {
    // a deployment with no gateway prices each call itself
    buildPricedConfig: (
      extra: Record<string, unknown>,
      taskProfile: Record<string, unknown> = {},
    ) => buildConfig(extra, { prices }, taskProfile),

    buildBareConfig: (taskProfile: Record<string, unknown>) => buildConfig({}, {}, taskProfile),

    // a deployment with a gateway sets no prices, because the gateway prices each reply
    buildGatewayConfig: (chosen: Record<string, unknown> = {}) =>
      buildConfig(
        {
          spendStop: {
            control: 'http://127.0.0.1:18091',
            token: 'deployment:gateway-control',
            modelURL: 'http://127.0.0.1:18090',
          },
        },
        chosen,
      ),
    prices,
  };
}

test('it reads the conversation clock interval in milliseconds', () => {
  const ctx = setupTest();

  const result = deploymentConfigSchema.safeParse({
    ...ctx.buildGatewayConfig(),
    conversation: { wake_after: '15m' },
  });

  expect(result.data?.conversation).toStrictEqual({ wake_after: 900_000 });
});

test('it leaves the conversation clock off without an interval', () => {
  const ctx = setupTest();

  const result = deploymentConfigSchema.safeParse({
    ...ctx.buildGatewayConfig(),
    conversation: {},
  });

  expect(result.data?.conversation).toStrictEqual({});
});

test.each(['0s', 'soon', 15])('it rejects the conversation clock interval %p', (interval) => {
  const ctx = setupTest();

  const result = deploymentConfigSchema.safeParse({
    ...ctx.buildGatewayConfig(),
    conversation: { wake_after: interval },
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['conversation', 'wake_after'] });
});

test('it rejects a ChatGPT plan profile without a spendStop section and names the profile', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse(ctx.buildPricedConfig({}));

  expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toStrictEqual([
    [
      'models.profiles.loop-plan.plan_login',
      "the profile loop-plan sets plan_login, and the spendStop section is unset, which the server needs to reach the model gateway's logins",
    ],
  ]);
});

test('it reads a plan profile when the config has a spendStop section', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse(ctx.buildGatewayConfig());

  expect(result.success).toBeTrue();
});

test('it reads an OpenAI API key profile when the config has no spendStop section', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse(ctx.buildPricedConfig({}, { plan_login: false }));

  expect(result.success).toBeTrue();
});

test('it rejects the prices of each profile beside a spendStop section, and names the route prices', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse(ctx.buildGatewayConfig({ prices: ctx.prices }));

  expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toStrictEqual([
    [
      'models.profiles.chat-direct.prices',
      expect.stringContaining("set the route's prices in the gateway's config"),
    ],
    [
      'models.profiles.loop-plan.prices',
      expect.stringContaining("set the route's prices in the gateway's config"),
    ],
  ]);
});

test('it rejects a task role whose profile sets no prices when the config has no spendStop section', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse(ctx.buildBareConfig({ plan_login: false }));

  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toStrictEqual([
    'models.roles.task',
  ]);
});

test('it refuses a wallet section with no vault section and no computer section', () => {
  const ctx = setupTest();
  const result = deploymentConfigSchema.safeParse({ ...ctx.buildGatewayConfig(), wallet: {} });

  expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toStrictEqual([
    ['vault', 'the vault section is unset, and the wallet needs it'],
    ['computer', 'the computer section is unset, and the wallet needs it'],
  ]);
});

test('it refuses a wallet section with a vault section and no computer section', () => {
  const ctx = setupTest();

  const result = deploymentConfigSchema.safeParse({
    ...ctx.buildGatewayConfig(),
    vault: {},
    wallet: {},
  });

  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toStrictEqual([
    'computer',
    'computer',
  ]);
});

test('it reads a wallet section beside a vault and a computer section, with a 3% margin', () => {
  const ctx = setupTest();

  const result = deploymentConfigSchema.safeParse({
    ...ctx.buildGatewayConfig(),
    computer: {},
    vault: {},
    wallet: {},
  });

  expect(result.data?.wallet).toStrictEqual({ conversion_margin: 0.03 });
});
