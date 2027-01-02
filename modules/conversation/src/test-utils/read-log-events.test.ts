import { expect, test } from 'bun:test';
import { readLogEvents } from './read-log-events.ts';
import { startChatHost } from './start-chat-host.ts';

test('it reads the envelope of each event in the log, oldest first', async () => {
  const chatHost = await startChatHost();

  await chatHost.owner.act('conversation.post', { text: 'Morning' });
  await chatHost.owner.act('conversation.post', { text: 'Lunch at one' });

  const events = await readLogEvents(chatHost.store);

  const kinds = events.map((event) => event.kind);

  expect(kinds.filter((kind) => kind.startsWith('threads.'))).toStrictEqual([
    'threads.opened',
    'threads.assigned',
    'threads.delivered',
    'threads.delivered',
  ]);
});
