import { createAnthropicKey } from '@heynixie/model-provider';
import { createTestProvider } from '@heynixie/model-provider/test-utils';
import type { NixieModelDeps } from '../start/types.ts';
import type { TestModelOptions } from './types.ts';

export function buildTestModel(
  options: TestModelOptions,
): Required<Pick<NixieModelDeps, 'providers' | 'first'>> {
  const listed = createAnthropicKey().models.find((model) => model.id === options.model);

  const provider = createTestProvider({
    profile: {
      api: 'anthropic-messages',
      model: options.model,
      baseURL: options.baseURL,
      credential: { kind: options.plan === true ? 'claude_plan' : 'api_key' },
      effort: options.effort,
      cacheLifetime: 'short',
    },
    contextWindow: options.contextWindow,
    ...(listed?.prices ? { prices: listed.prices } : {}),
  });

  return {
    providers: [provider],
    first: { choice: { provider: provider.id, model: options.model, effort: options.effort } },
  };
}
