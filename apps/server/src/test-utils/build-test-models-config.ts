import type { ModelsConfig } from '@heynixie/models';
import { modelsConfigSchema } from '@heynixie/models';

export interface TestModelsConfigOptions {
  readonly modelURL: string;

  readonly contextTokens?: number;

  // puts the conversation on the Agent SDK harness, for a suite of the conversation guest; left
  // out, the conversation, task and checker roles run on the loop harness, and the call role on
  // the Agent SDK
  readonly harness?: 'agent-sdk';
}

const prices = { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 };

// a window so wide that no test's transcript reaches a compaction
const loopWindowTokens = 10_000_000;

export function buildTestModelsConfig(options: TestModelsConfigOptions): ModelsConfig {
  const direct = {
    harness: 'agent-sdk',
    base_url: options.modelURL,
    credential: 'deployment:anthropic',
    auth_header: 'x-api-key',
    model: 'claude-test-1',
    effort: 'low',
    prices,
  };

  if (options.harness === 'agent-sdk') {
    return modelsConfigSchema.parse({
      profiles: {
        'chat-direct': {
          ...direct,
          ...(options.contextTokens === undefined ? {} : { context_tokens: options.contextTokens }),
        },
      },
      roles: { conversation: 'chat-direct' },
    });
  }

  return modelsConfigSchema.parse({
    profiles: {
      'chat-loop': {
        harness: 'loop',
        api: 'anthropic-messages',
        base_url: options.modelURL,
        credential: 'deployment:anthropic',
        model: 'claude-sonnet-5-5',
        effort: 'low',
        context_window: options.contextTokens ?? loopWindowTokens,
        prices,
      },
      'chat-direct': direct,
    },
    roles: { conversation: 'chat-loop', call: 'chat-direct' },
  });
}
