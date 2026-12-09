import type { ModelAnswer } from '@heynixie/wire/loop';

export function buildMockLoopAnswer(text: string): Extract<ModelAnswer, { type: 'answer' }> {
  return {
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 20,
    },
  };
}
