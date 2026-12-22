import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { isConversationMessage } from './is-conversation-message.ts';

test.each([
  ['a message sent to the conversation', 'threads.delivered', 'conversation', true],
  ['a message the assistant said in it', 'threads.said', 'conversation', true],
  ["a message sent to a task's thread", 'threads.delivered', 'tasks/task-1', false],
  ['a message a task said on its own thread', 'threads.said', 'tasks/task-1', false],
  ['an event that adds no message', 'threads.taken', 'conversation', false],
])('it answers for %s', (_name, eventKind, threadID, expected) => {
  const event = buildMockWireEvent({ eventKind, clear: { threadID } });

  expect(isConversationMessage(event)).toBe(expected);
});
