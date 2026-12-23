import type { ModelProvider } from '@heynixie/agent';
import type { NixieModelDeps } from '../../start/build-nixie-features.ts';

// The deployment's model binding for the story, whose every profile asks the provider given.
export function buildStoryModel(provider: ModelProvider): NixieModelDeps {
  return {
    bootstrap: {
      profile: {
        api: 'anthropic-messages',
        model: 'orchard-large',
        baseURL: 'https://models.orchard.test/v1',
        credential: { kind: 'api_key' },
        effort: 'medium',
        cacheLifetime: 'short',
      },
      contextWindow: 200_000,
    },
    send: () => Promise.reject(new Error('the story sends no model request')),
    harness: () => provider,
  };
}
