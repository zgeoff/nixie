import { expect, test } from 'bun:test';
import { addToolSearch } from './add-tool-search.ts';

test('it puts a search for each tool that waits before the answer that uses it', () => {
  const answer = {
    toolUses: [
      { name: 'time_now', input: {} },
      { name: 'execute', input: {} },
      { name: 'mail_send', input: {} },
      { name: 'mail_send', input: {} },
    ],
  };

  expect(addToolSearch(answer)).toStrictEqual([
    { toolUses: [{ name: 'tool_search', input: { query: 'mail_send' } }] },
    answer,
  ]);
});
