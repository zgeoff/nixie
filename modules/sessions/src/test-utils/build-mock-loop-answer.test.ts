import { expect, test } from 'bun:test';
import { buildMockLoopAnswer } from './build-mock-loop-answer';

test('it builds an answer that ends its turn with the text it gets', () => {
  expect(buildMockLoopAnswer('Bed 3 holds kale.')).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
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
  });
});
