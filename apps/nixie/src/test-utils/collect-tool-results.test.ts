import { expect, test } from 'bun:test';
import { collectToolResults } from './collect-tool-results.ts';

test('it reads each tool result with its call ID, error flag and text, from string or block content', () => {
  const body = JSON.stringify({
    model: 'claude-haiku-5-5',
    messages: [
      { role: 'user', content: 'Plant the leeks.' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_a', name: 'x', input: {} }] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_a', content: 'Done.', is_error: false },
          {
            type: 'tool_result',
            tool_use_id: 'toolu_b',
            content: [{ type: 'text', text: 'Refused.' }],
            is_error: true,
          },
        ],
      },
    ],
  });

  expect(collectToolResults(body)).toStrictEqual([
    { toolUseID: 'toolu_a', isError: false, text: 'Done.' },
    { toolUseID: 'toolu_b', isError: true, text: 'Refused.' },
  ]);
});

test('it reads no tool results from a body with no messages', () => {
  expect(collectToolResults('{"model":"claude-haiku-5-5"}')).toStrictEqual([]);
});
