import { expect, test } from 'bun:test';
import { createAnthropicKey } from '@heynixie/model-provider';
import invariant from 'tiny-invariant';
import { buildTestModel } from './build-test-model.ts';

test('it prices a model that the Anthropic list holds at its list price', () => {
  const model = buildTestModel({
    baseURL: 'http://127.0.0.1:5432/claude',
    model: 'claude-haiku-5-5',
    effort: 'medium',
    contextWindow: 200_000,
  });

  const listed = createAnthropicKey().models.find((entry) => entry.id === 'claude-haiku-5-5');

  invariant(listed?.prices, 'the Anthropic list must price the model');

  expect(model.providers[0]?.models[0]?.prices).toStrictEqual(listed.prices);
});

test.each([
  { options: {}, effort: 'medium', credential: 'api_key' },
  { options: { plan: true }, effort: 'low', credential: 'claude_plan' },
] as const)('it seeds the scripted model with the $credential request format', (row) => {
  const model = buildTestModel({
    baseURL: 'http://127.0.0.1:5432/claude',
    model: 'orchard-model',
    effort: row.effort,
    contextWindow: 80_000,
    ...row.options,
  });

  const [provider] = model.providers;

  invariant(provider, 'the fixture must offer a provider');

  expect({
    providers: model.providers.map((listed) => ({
      id: listed.id,
      reaches: listed.reaches,
      connect: listed.connect,
    })),
    first: model.first,
    profile: provider.buildProfile(model.first.choice),
  }).toStrictEqual({
    providers: [
      { id: 'home', reaches: { origin: 'http://127.0.0.1:5432' }, connect: { kind: 'none' } },
    ],
    first: { choice: { provider: 'home', model: 'orchard-model', effort: row.effort } },
    profile: {
      api: 'anthropic-messages',
      baseURL: 'http://127.0.0.1:5432/claude',
      credential: { kind: row.credential },
      model: 'orchard-model',
      effort: row.effort,
      cacheLifetime: 'short',
      unlisted: { contextWindow: 80_000 },
    },
  });
});
