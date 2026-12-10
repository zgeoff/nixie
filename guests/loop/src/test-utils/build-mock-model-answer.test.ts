import { expect, test } from 'bun:test';
import { modelAnswerSchema } from '@heynixie/wire/loop';
import { buildMockModelAnswer } from './build-mock-model-answer';

test('it builds an answer that the wire schema accepts and that holds the text', () => {
  const answer = buildMockModelAnswer('Chard.');

  expect(modelAnswerSchema.parse(answer)).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'Chard.' }],
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-sonnet-4-5' },
    },
    stop: 'end',
    usage: {
      uncachedInputTokens: 40,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 9,
    },
  });
});
