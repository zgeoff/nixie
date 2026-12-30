import { expect, test } from 'bun:test';
import { buildMockThreadMessage } from './build-mock-thread-message.ts';
import { buildMockThreadRead } from './build-mock-thread-read.ts';

test('it builds the only page of the conversation, with the messages the test gives', () => {
  const read = buildMockThreadRead({ messages: [buildMockThreadMessage()] });

  expect({
    threadID: read.thread.threadID,
    messages: read.messages.map((message) => message.messageID),
    next: read.next,
  }).toStrictEqual({ threadID: 'conversation', messages: ['msg-1'], next: null });
});
