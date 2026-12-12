import type { AnswerBlock, ModelAnswer, ModelCallUsage } from '@heynixie/wire/loop';

// an answer that reports its usage, which a test can spread and change
type ReportedAnswer = Extract<ModelAnswer, { type: 'answer' }> & { readonly usage: ModelCallUsage };

interface MockCall {
  readonly name: string;
  readonly input: Extract<AnswerBlock, { type: 'call' }>['input'];
}

// An answer that stops for its calls, each with the ID `toolu_<place + 1>`.
export function buildMockLoopCallAnswer(calls: readonly MockCall[]): ReportedAnswer {
  return {
    type: 'answer',
    message: {
      role: 'assistant',
      content: calls.map((call, place) => ({
        type: 'call' as const,
        id: `toolu_${String(place + 1)}`,
        name: call.name,
        input: call.input,
      })),
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    },
    stop: 'calls',
    usage: {
      uncachedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 20,
    },
  };
}
