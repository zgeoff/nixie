import type { ModelAnswer, ModelCallUsage } from '@heynixie/wire/loop';

// an answer that reports its usage, which a test can spread and change
type ReportedAnswer = Extract<ModelAnswer, { type: 'answer' }> & { readonly usage: ModelCallUsage };

export function buildMockLoopAnswer(text: string): ReportedAnswer {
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
