import type { ModelAnswer } from '@heynixie/wire/loop';

// An answer that ends its turn with one text block.
export function buildMockModelAnswer(text: string): ModelAnswer {
  return {
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-5-5' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
    },
  };
}
