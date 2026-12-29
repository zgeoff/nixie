import { expect, test } from 'bun:test';
import { createTestProvider } from './create-test-provider.ts';

test('it offers one unpriced model with no connection required', () => {
  const provider = createTestProvider({
    profile: {
      api: 'openai-responses',
      model: 'orchard-large',
      baseURL: 'http://127.0.0.1:8080/v1',
      credential: { kind: 'api_key' },
      effort: 'high',
      cacheLifetime: 'short',
    },
    contextWindow: 50_000,
  });

  expect(provider).toStrictEqual({
    id: 'home',
    name: 'Test model',
    connect: { kind: 'none' },
    reaches: { origin: 'http://127.0.0.1:8080' },
    models: [
      {
        id: 'orchard-large',
        name: 'orchard-large',
        contextWindow: 50_000,
        efforts: ['high', 'medium', 'low', 'xhigh', 'max'],
        prices: null,
      },
    ],
    buildProfile: expect.any(Function),
    findPrice: expect.any(Function),
  });
});

test('it uses the fixture names, pictures, and prices', () => {
  const prices = { input: 2, output: 4, cachedInput: 1, cacheWrite: 3, cacheWrite1h: 5 };

  const provider = createTestProvider({
    id: 'shed',
    name: 'The shed',
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-small',
      baseURL: 'http://127.0.0.1:8080',
      credential: { kind: 'api_key' },
      effort: 'low',
      cacheLifetime: 'short',
    },
    contextWindow: 20_000,
    pictures: null,
    prices,
  });

  const usage = {
    inputTokens: 100_000,
    outputTokens: 50_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };

  expect({
    id: provider.id,
    name: provider.name,
    models: provider.models,
    price: provider.findPrice('orchard-small', usage),
  }).toStrictEqual({
    id: 'shed',
    name: 'The shed',
    models: [
      {
        id: 'orchard-small',
        name: 'orchard-small',
        contextWindow: 20_000,
        efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        pictures: null,
        prices,
      },
    ],
    price: 0.4,
  });
});

test.each([
  { added: undefined, contextWindow: 50_000 },
  { added: { contextWindow: 256_000 }, contextWindow: 256_000 },
])('it builds an unlisted profile with a $contextWindow token window', (row) => {
  const provider = createTestProvider({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'http://127.0.0.1:8080',
      credential: { kind: 'claude_plan' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 50_000,
  });

  const profile = provider.buildProfile(
    { provider: 'home', model: 'orchard-large', effort: 'high', cacheFor: 'hour' },
    row.added,
  );

  expect(profile).toStrictEqual({
    api: 'anthropic-messages',
    model: 'orchard-large',
    baseURL: 'http://127.0.0.1:8080',
    credential: { kind: 'claude_plan' },
    effort: 'high',
    cacheLifetime: 'long',
    unlisted: { contextWindow: row.contextWindow },
  });
});
