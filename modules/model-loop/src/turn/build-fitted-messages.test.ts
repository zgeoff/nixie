import { expect, test } from 'bun:test';
import type { ModelMessage } from '@heynixie/agent';
import { buildFittedMessages } from './build-fitted-messages.ts';

function setupTest() {
  const call: ModelMessage = {
    role: 'assistant',
    content: [{ type: 'call', id: 'c-1', name: 'fetch_page', input: { url: 'page' } }],
    source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
  };

  return { call };
}

test('it keeps a transcript that fits as it is', () => {
  const messages: ModelMessage[] = [
    { role: 'user', text: 'Hello.' },
    { role: 'user', text: 'Still there?' },
  ];

  expect(buildFittedMessages(messages, 1000)).toStrictEqual(messages);
});

test('it cuts a tool result too large for the budget and keeps its call', () => {
  const ctx = setupTest();

  const fitted = buildFittedMessages(
    [
      { role: 'user', text: 'Read the page.' },
      ctx.call,
      { role: 'result', callID: 'c-1', name: 'fetch_page', isError: false, text: 'x'.repeat(4000) },
    ],
    100,
  );

  expect(fitted.map((message) => message.role)).toStrictEqual(['user', 'assistant', 'result']);

  expect(fitted.at(-1)).toMatchObject({
    text: expect.stringContaining('(Cut here: 3900 more characters were too long to send.)'),
  });
});

test('it drops the oldest messages first and opens on a user message', () => {
  const ctx = setupTest();

  const fitted = buildFittedMessages(
    [
      { role: 'user', text: 'a'.repeat(20) },
      ctx.call,
      { role: 'result', callID: 'c-1', name: 'fetch_page', isError: false, text: 'b'.repeat(20) },
      { role: 'user', text: 'c'.repeat(20) },
      { role: 'user', text: 'd'.repeat(20) },
    ],
    20,
  );

  expect(fitted).toStrictEqual([
    { role: 'user', text: 'c'.repeat(20) },
    { role: 'user', text: 'd'.repeat(20) },
  ]);
});

test('it keeps the previous summary whole and fits the messages after it', () => {
  const summary: ModelMessage = {
    role: 'user',
    text: `<system-message type="summary" id="a1b2c3d4e5f6" at="Thu 1 Jan, 00:00, UTC">\n${'s'.repeat(4)}\n</system-message id="a1b2c3d4e5f6">`,
  };

  const fitted = buildFittedMessages(
    [summary, { role: 'user', text: 'a'.repeat(40) }, { role: 'user', text: 'b'.repeat(40) }],
    40,
  );

  expect(fitted).toStrictEqual([summary, { role: 'user', text: 'b'.repeat(40) }]);
});
