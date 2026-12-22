import { expect, test } from 'bun:test';
import { pickDoneValue } from './pick-done-value.ts';
import { startChatHost } from './start-chat-host.ts';

test('it holds what the user posts and what the feature beside it sends, and answers neither', async () => {
  const chatHost = await startChatHost();

  await chatHost.owner.act('conversation.post', { text: 'Morning' });
  await chatHost.sendReading('n-1', 'Soil is dry in bed 3');

  const owner = await chatHost.restart();
  const read = await owner.act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    expect.objectContaining({ text: 'Morning' }),
    expect.objectContaining({ text: 'Soil is dry in bed 3' }),
  ]);
});
