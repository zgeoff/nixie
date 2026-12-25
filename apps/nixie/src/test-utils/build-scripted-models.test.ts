import { expect, test } from 'bun:test';
import { buildScriptedModels } from './build-scripted-models.ts';

test('it builds a model at home with no price, and a priced one in the shed', () => {
  const built = buildScriptedModels();

  expect({
    first: built.first.choice,
    models: built.providers.map((provider) => ({
      id: provider.id,
      connect: provider.connect,
      model: provider.models[0]?.id,
      prices: provider.models[0]?.prices,
    })),
  }).toStrictEqual({
    first: { provider: 'home', model: 'orchard-large', effort: 'medium' },
    models: [
      { id: 'home', connect: { kind: 'none' }, model: 'orchard-large', prices: null },
      {
        id: 'shed',
        connect: { kind: 'none' },
        model: 'orchard-small',
        prices: { input: 1, cachedInput: 1, cacheWrite: 1, cacheWrite1h: 1, output: 10 },
      },
    ],
  });
});
