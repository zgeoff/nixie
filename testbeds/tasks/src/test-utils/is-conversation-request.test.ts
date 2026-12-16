import { expect, test } from 'bun:test';
import { isConversationRequest } from './is-conversation-request.ts';

test('it accepts a request that offers tasks_start, and refuses one that does not', () => {
  const tool = { description: '', inputSchema: {} };

  expect([
    isConversationRequest({
      cacheKey: 'a',
      system: '',
      tools: [{ name: 'tasks_start', ...tool }],
      messages: [],
    }),
    isConversationRequest({
      cacheKey: 'b',
      system: '',
      tools: [{ name: 'notes_list', ...tool }],
      messages: [],
    }),
  ]).toStrictEqual([true, false]);
});
