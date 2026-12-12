import { expect, test } from 'bun:test';
import { buildMockLoopCallAnswer } from './build-mock-loop-call-answer';

test('it builds an answer that stops for the calls it gets, in order', () => {
  expect(
    buildMockLoopCallAnswer([
      { name: 'mcp__nixie__tool_search', input: { query: 'notes' } },
      { name: 'mcp__nixie__notes_read', input: { query: 'bed 3' } },
    ]),
  ).toStrictEqual({
    type: 'answer',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'call',
          id: 'toolu_1',
          name: 'mcp__nixie__tool_search',
          input: { query: 'notes' },
        },
        { type: 'call', id: 'toolu_2', name: 'mcp__nixie__notes_read', input: { query: 'bed 3' } },
      ],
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
  });
});
