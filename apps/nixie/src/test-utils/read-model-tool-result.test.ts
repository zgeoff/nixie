import { expect, test } from 'bun:test';
import { readModelToolResult } from './read-model-tool-result.ts';

test('it returns the text of the tool result with the given ID, though another result comes first', () => {
  const body = JSON.stringify({
    messages: [
      { role: 'user', content: 'Which notes do I have?' },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_list', content: '["Seed list"]' },
          {
            type: 'tool_result',
            tool_use_id: 'toolu_read',
            content: [
              { type: 'text', text: 'Beans, ' },
              { type: 'text', text: 'peas' },
            ],
          },
        ],
      },
    ],
  });

  expect(readModelToolResult(body, 'toolu_read')).toBe('Beans, peas');
});

test('it returns null when the request carries no result for the given ID', () => {
  const body = JSON.stringify({
    messages: [
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_list', content: '[]' }],
      },
    ],
  });

  expect(readModelToolResult(body, 'toolu_read')).toBeNull();
});

test("it returns null when the result comes in a message that isn't the user's, which a provider refuses", () => {
  const body = JSON.stringify({
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_read', content: 'Beans' }],
      },
    ],
  });

  expect(readModelToolResult(body, 'toolu_read')).toBeNull();
});
