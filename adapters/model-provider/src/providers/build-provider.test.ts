import { expect, test } from 'bun:test';
import type { ProviderProfile } from '../types.ts';
import { anthropicKey } from './anthropic-key.ts';
import { chatgptPlan } from './chatgpt-plan.ts';
import { claudePlan } from './claude-plan.ts';
import { deploymentProvider } from './deployment-provider.ts';
import { openRouter } from './open-router.ts';
import { openaiKey } from './openai-key.ts';

test.each([
  ['claude-plan', claudePlan(), 'https://api.anthropic.com', 'authorization'],
  ['anthropic-key', anthropicKey(), 'https://api.anthropic.com', 'x-api-key'],
  ['chatgpt-plan', chatgptPlan(), 'https://chatgpt.com', 'authorization'],
  ['openai-key', openaiKey(), 'https://api.openai.com', 'authorization'],
  ['openrouter', openRouter(), 'https://openrouter.ai', 'authorization'],
] as const)(
  'it sends the credential of %s to its own address alone, and prices every model it names',
  (id, provider, origin, header) => {
    const sites = provider.connect.sites;
    const unpriced = provider.models.filter((model) => model.prices === null);

    expect({
      id: provider.id,
      origins: sites.origins,
      header: sites.placement.header,
    }).toStrictEqual({ id, origins: [origin], header });

    expect(provider.models.length).toBeGreaterThan(5);

    expect(
      provider.models.every((model) => model.contextWindow > 0 && model.efforts.length > 0),
    ).toBe(true);

    // OpenRouter's routers bill at some other model's price, so nixie knows none for them.
    expect(unpriced.every((model) => model.id.startsWith('openrouter/'))).toBe(true);
  },
);

test('it prices a cache write at the rate of its lifetime', () => {
  const short = claudePlan();
  const long = claudePlan({ cacheLifetime: 'long' });
  const model = 'claude-sonnet-5-5';

  const usage = {
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 1_000_000,
  };

  expect([short.price(model, usage), long.price(model, usage)]).toStrictEqual([4.5, 6]);
});

test('it names the one endpoint that may answer for a model', () => {
  const provider = openRouter({ endpoints: { 'orchard/pear-1': 'greenhouse/fp8' } });

  expect([
    provider.buildProfile('orchard/pear-1', 'high').credential,
    provider.buildProfile('orchard/pear-2', 'high').credential,
  ]).toStrictEqual([
    { kind: 'openrouter_key', endpoint: 'greenhouse/fp8' },
    { kind: 'openrouter_key' },
  ]);
});

test('it offers the model in the settings first, when the list has no such model', () => {
  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'orchard-large',
    baseURL: 'http://127.0.0.1:8080',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const provider = deploymentProvider({ profile, contextWindow: 50_000 });

  expect(provider.models[0]).toMatchObject({ id: 'orchard-large', contextWindow: 50_000 });
  expect(provider.buildProfile('orchard-large', 'medium')).toStrictEqual(profile);
});

test('it keeps the window that the settings give a model on the list, and its price', () => {
  const provider = deploymentProvider({
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: 'https://models.orchard.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 50_000,
  });

  const offered = provider.models.filter((model) => model.id === 'claude-haiku-5-5');

  expect(offered).toStrictEqual([
    expect.objectContaining({
      contextWindow: 50_000,
      prices: { input: expect.any(Number), output: expect.any(Number) },
    }),
  ]);
});
