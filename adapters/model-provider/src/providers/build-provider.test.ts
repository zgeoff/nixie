import { expect, test } from 'bun:test';
import type { ProviderProfile } from '../types.ts';
import { createAnthropicKey } from './create-anthropic-key.ts';
import { createClaudePlan } from './create-claude-plan.ts';
import { createDeploymentProvider } from './create-deployment-provider.ts';
import { createOpenRouter } from './create-open-router.ts';
import { createOpenaiKey } from './create-openai-key.ts';

function setupTest() {
  const home: ProviderProfile = {
    api: 'openai-responses',
    model: 'orchard-large',
    baseURL: 'http://192.168.1.20:8080/v1',
    credential: { kind: 'api_key' },
    effort: 'high',
    cacheLifetime: 'short',
  };

  return { home };
}

test.each([
  {
    provider: createAnthropicKey(),
    id: 'anthropic-key',
    site: 'https://api.anthropic.com',
    path: '/v1/messages',
    header: 'x-api-key',
  },
  {
    provider: createClaudePlan(),
    id: 'claude-plan',
    site: 'https://api.anthropic.com',
    path: '/v1/messages',
    header: 'authorization',
  },
  {
    provider: createOpenaiKey(),
    id: 'openai-key',
    site: 'https://api.openai.com',
    path: '/v1/responses',
    header: 'authorization',
  },
  {
    provider: createOpenRouter(),
    id: 'openrouter',
    site: 'https://openrouter.ai',
    path: '/api/v1/messages',
    header: 'authorization',
  },
])('it sends the credential of $id to its one address alone', (row) => {
  const provider = row.provider;

  expect({
    id: provider.id,
    reaches: provider.reaches,
    sites: provider.connect.sites,
  }).toMatchObject({
    id: row.id,
    reaches: { origin: row.site },
    sites: { origins: [row.site], paths: [row.path], placement: { header: row.header } },
  });
});

test('it offers each listed model with its window, efforts and prices', () => {
  const offered = createAnthropicKey().models.find((model) => model.id === 'claude-haiku-5-5');

  expect(offered).toStrictEqual({
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    contextWindow: expect.any(Number),
    efforts: ['medium', 'low', 'high', 'xhigh', 'max'],
    prices: { input: expect.any(Number), output: expect.any(Number) },
  });
});

test('it builds the profile of a whole choice', () => {
  const profile = createAnthropicKey().buildProfile({
    provider: 'anthropic-key',
    model: 'claude-haiku-5-5',
    effort: 'max',
    cacheFor: 'hour',
  });

  expect(profile).toStrictEqual({
    api: 'anthropic-messages',
    baseURL: 'https://api.anthropic.com',
    credential: { kind: 'api_key' },
    model: 'claude-haiku-5-5',
    effort: 'max',
    cacheLifetime: 'long',
  });
});

test('it keeps a provider pin only on Messages API key profiles', () => {
  const choice = { model: 'orchard/pear-1', effort: 'high', upstream: 'greenhouse/fp8' };

  const credentials = [createOpenRouter(), createOpenaiKey(), createClaudePlan()].map(
    (provider) => provider.buildProfile({ ...choice, provider: provider.id }).credential,
  );

  expect(credentials).toStrictEqual([
    { kind: 'openrouter_key', upstream: 'greenhouse/fp8' },
    { kind: 'api_key' },
    { kind: 'claude_plan' },
  ]);
});

test('it lets a user pin the upstream of each OpenRouter model, and of no other', () => {
  expect([
    createOpenRouter().models.every((model) => model.canPinUpstream === true),
    createAnthropicKey().models.some((model) => model.canPinUpstream === true),
  ]).toStrictEqual([true, false]);
});

test('it prices usage from the model it names, and knows none for a model off its list', () => {
  const provider = createAnthropicKey();

  const usage = {
    inputTokens: 100_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
  };

  const listed = provider.models.find((model) => model.id === 'claude-haiku-5-5');

  expect([
    provider.findPrice('claude-haiku-5-5', usage),
    provider.findPrice('claude-unheard-of', usage),
  ]).toStrictEqual([(listed?.prices?.input ?? 0) / 10, null]);
});

test('it corrects one line of the OpenRouter list', () => {
  const provider = createOpenRouter({
    adjust: { 'anthropic/claude-haiku-5.5': { pictures: null, canLoadTools: false } },
  });

  const adjusted = provider.models.filter((model) => model.canLoadTools === false);

  expect(adjusted).toMatchObject([
    { id: 'anthropic/claude-haiku-5.5', pictures: null, canLoadTools: false },
  ]);
});

test('it refuses an images.bytes past 24 MiB, naming the key and the largest value', () => {
  const pictures = { count: 10, bytes: 24 * 1024 * 1024 + 1 };

  expect(() =>
    createOpenRouter({ adjust: { 'anthropic/claude-haiku-5.5': { pictures } } }),
  ).toThrowWithMessage(Error, /set pictures\.bytes to 25165824 \(24 MiB\) at most/u);
});

test("it refuses to adjust a model that OpenRouter doesn't list", () => {
  expect(() => createOpenRouter({ adjust: { 'garden/none': {} } })).toThrowWithMessage(
    Error,
    /garden\/none/u,
  );
});

test('it offers the one model at home, at the range of its own address', () => {
  const ctx = setupTest();
  const provider = createDeploymentProvider({ profile: ctx.home, contextWindow: 50_000 });

  expect({
    connect: provider.connect,
    reaches: provider.reaches,
    models: provider.models,
    unlisted: provider.buildProfile({ provider: 'home', model: 'orchard-large', effort: 'high' })
      .unlisted,
  }).toStrictEqual({
    connect: { kind: 'none' },
    reaches: { origin: 'http://192.168.1.20:8080', within: '192.168.1.20/32' },
    models: [
      {
        id: 'orchard-large',
        name: 'orchard-large',
        contextWindow: 50_000,
        efforts: ['high', 'medium', 'low', 'xhigh', 'max'],
        prices: null,
      },
    ],
    unlisted: { contextWindow: 50_000 },
  });
});

test.each([
  {
    title: 'a wide range, because it has a key',
    baseURL: 'http://shed.example:8080',
    within: '192.168.1.0/24',
    readKey: () => Promise.resolve('fern-key'),
    issue: /one address/u,
  },
  {
    title: 'no range for a name',
    baseURL: 'http://shed.example:8080',
    within: undefined,
    readKey: undefined,
    issue: /set within/u,
  },
])('it refuses plain http to a model at home with $title', (row) => {
  const ctx = setupTest();

  expect(() =>
    createDeploymentProvider({
      profile: { ...ctx.home, baseURL: row.baseURL },
      contextWindow: 50_000,
      ...(row.within === undefined ? {} : { within: row.within }),
      ...(row.readKey === undefined ? {} : { readKey: row.readKey }),
    }),
  ).toThrowWithMessage(Error, row.issue);
});

test('it takes a wide range over plain http when the model takes no key', () => {
  const ctx = setupTest();

  const provider = createDeploymentProvider({
    profile: { ...ctx.home, baseURL: 'http://shed.example:8080' },
    contextWindow: 50_000,
    within: '192.168.1.0/24',
  });

  expect(provider.reaches).toStrictEqual({
    origin: 'http://shed.example:8080',
    within: '192.168.1.0/24',
  });
});

test('it offers a model at home that sees no picture', () => {
  const ctx = setupTest();

  const provider = createDeploymentProvider({
    profile: ctx.home,
    contextWindow: 50_000,
    pictures: null,
  });

  expect(provider.models[0]?.pictures).toBeNull();
});
