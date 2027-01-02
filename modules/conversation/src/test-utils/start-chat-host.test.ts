import { expect, test } from 'bun:test';
import { pickDoneValue } from './pick-done-value.ts';
import { startChatHost } from './start-chat-host.ts';

test('it holds what the user posts and what the feature beside it sends, and answers neither', async () => {
  const chatHost = await startChatHost();
  const thread = await chatHost.openThread('Morning');

  await chatHost.sendReading(thread.inboxID, 'n-1', 'Soil is dry in bed 3');

  const owner = await chatHost.restart();
  const read = await owner.act('conversation.read-thread', { threadID: thread.threadID });

  expect(pickDoneValue(read).messages.map((message) => message.text)).toStrictEqual([
    'Morning',
    'Soil is dry in bed 3',
  ]);
});
