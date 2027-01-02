import { expect, test } from 'bun:test';
import { createAnthropicKey } from './create-anthropic-key.ts';
import { createClaudePlan } from './create-claude-plan.ts';
import { createOpenRouter } from './create-open-router.ts';
import { createOpenaiKey } from './create-openai-key.ts';

test.each([
  {
    provider: createAnthropicKey(),
    id: 'anthropic-key',
    credentialName: 'API key',
    site: 'https://api.anthropic.com',
    path: '/v1/messages',
    header: 'x-api-key',
  },
  {
    provider: createClaudePlan(),
    id: 'claude-plan',
    credentialName: 'token',
    site: 'https://api.anthropic.com',
    path: '/v1/messages',
    header: 'authorization',
  },
  {
    provider: createOpenaiKey(),
    id: 'openai-key',
    credentialName: 'API key',
    site: 'https://api.openai.com',
    path: '/v1/responses',
    header: 'authorization',
  },
  {
    provider: createOpenRouter(),
    id: 'openrouter',
    credentialName: 'API key',
    site: 'https://openrouter.ai',
    path: '/api/v1/messages',
    header: 'authorization',
  },
])('it names the credential of $id, and sends it to its one address alone', (row) => {
  const provider = row.provider;

  expect({
    id: provider.id,
    reaches: provider.reaches,
    credentialName: provider.connect.credentialName,
    sites: provider.connect.sites,
  }).toMatchObject({
    id: row.id,
    credentialName: row.credentialName,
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
    prices: expect.objectContaining({
      input: expect.any(Number),
      cachedInput: expect.any(Number),
      longPrompt: expect.objectContaining({ overTokens: 100_000 }),
    }),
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
  expect([createOpenRouter().canPinUpstream, createAnthropicKey().canPinUpstream]).toStrictEqual([
    true,
    undefined,
  ]);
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

test('it offers an OpenRouter model with the picture support and prices from its list', () => {
  const model = createOpenRouter().models.find((offered) => offered.id === 'cohere/command-a');

  expect(model).toStrictEqual({
    id: 'cohere/command-a',
    name: 'Cohere: Command A',
    contextWindow: 256_000,
    efforts: ['medium'],
    prices: { input: 2.5, cacheWrite: 0, cacheWrite1h: 0, cachedInput: 0, output: 10 },
    pictures: null,
  });
});

test("it tells the guest the window of a model that you typed in, and nothing of a listed one's", () => {
  const added = { contextWindow: 256_000 };
  const router = createOpenRouter();

  const pickWindow = (model: string) =>
    router.buildProfile({ provider: router.id, model, effort: 'high' }, added).unlisted;

  expect([pickWindow('garden/thistle-2'), pickWindow('anthropic/claude-haiku-5.5')]).toStrictEqual([
    { contextWindow: 256_000 },
    undefined,
  ]);
});

test.each([
  {
    title: 'a cache rate that you left out as input',
    usage: { inputTokens: 0, cacheReadTokens: 50_000, cacheWriteTokens: 50_000, outputTokens: 0 },
    dollars: 0.2,
  },
  {
    title: 'a long prompt at its long rate, output included',
    usage: { inputTokens: 200_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 100_000 },
    dollars: 0.8 + 1,
  },
])('it prices $title, for a model that you typed in', (row) => {
  const price = createOpenRouter().findPrice('garden/thistle-2', row.usage, {
    contextWindow: 256_000,
    prices: { input: 2, output: 6, longPrompt: { overTokens: 128_000, input: 4, output: 10 } },
  });

  expect(price).toBeCloseTo(row.dollars, 12);
});

test('it knows no price for a listed model whose entry of yours has none', () => {
  const usage = { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };

  const price = createAnthropicKey().findPrice('claude-haiku-5-5', usage, {
    contextWindow: 256_000,
  });

  expect(price).toBeNull();
});
