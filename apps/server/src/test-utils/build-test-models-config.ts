import type { ModelsConfig } from '@heynixie/models';
import { modelsConfigSchema } from '@heynixie/models';

export interface TestModelsConfigOptions {
  readonly modelURL: string;

  readonly contextTokens?: number;
}

const prices = { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 };

// a window so wide that no test's transcript reaches a compaction
const loopWindowTokens = 10_000_000;

export function buildTestModelsConfig(options: TestModelsConfigOptions): ModelsConfig {
  return modelsConfigSchema.parse({
    profiles: {
      'chat-loop': {
        api: 'anthropic-messages',
        base_url: options.modelURL,
        credential: 'deployment:anthropic',
        model: 'claude-sonnet-5-5',
        effort: 'low',
        context_window: options.contextTokens ?? loopWindowTokens,
        prices,
        tool_search: false,
      },
    },
    roles: { conversation: 'chat-loop' },
  });
}
