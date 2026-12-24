import { createDeploymentProvider } from '@heynixie/model-provider';
import type { NixieModelDeps } from '../start/build-nixie-features.ts';

// Two providers for a test whose harness answers from a script, so nothing is sent. Everything runs on
// orchard-large at home, with no known price and every tool loaded, until the test chooses
// orchard-small in the shed, which has a price and loads tools by search.
export function buildScriptedModels(): Required<Pick<NixieModelDeps, 'providers' | 'first'>> {
  const home = createDeploymentProvider({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'https://models.orchard.test/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
  });

  const shed = createDeploymentProvider({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-small',
      baseURL: 'https://models.shed.test/v1',
      credential: { kind: 'api_key' },
      effort: 'low',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
    prices: { input: 1, cacheWrite: 1, cacheWrite1h: 1, cachedInput: 1, output: 10 },
  });

  return {
    providers: [
      { ...home, models: home.models.map((model) => toFullyLoaded(model)) },
      { ...shed, id: 'shed', name: 'The shed' },
    ],
    first: { choice: { provider: 'home', model: 'orchard-large', effort: 'medium' } },
  };
}

function toFullyLoaded<Model extends object>(model: Model) {
  return { ...model, canLoadTools: false };
}
