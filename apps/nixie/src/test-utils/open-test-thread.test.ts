import { expect, test } from 'bun:test';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { openTestThread } from './open-test-thread.ts';

function setupTest() {
  return startAssistantTestHost([{ text: 'Noted.' }, { text: 'Noted again.' }], {
    isStoreInMemory: true,
  });
}

test('it opens a thread of its own each time, with the cause of its agent', async () => {
  const ctx = await setupTest();
  const first = await openTestThread(ctx.nixie.you, 'Sow the peas.');
  const second = await openTestThread(ctx.nixie.you, 'Sow the beans.');

  expect({ isSameThread: first.threadID === second.threadID, cause: second.cause }).toStrictEqual({
    isSameThread: false,
    cause: [
      { type: 'conversation.thread', id: second.threadID },
      { type: 'threads.thread', id: second.inboxID },
    ],
  });
});
