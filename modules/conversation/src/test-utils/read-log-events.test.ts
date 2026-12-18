import { expect, test } from 'bun:test';
import { readLogEvents } from './read-log-events.ts';
import { startConversationHost } from './start-conversation-host.ts';

function setupTest() {
  return startConversationHost();
}

test('it reads the envelope of each event in the log, oldest first', async () => {
  const ctx = await setupTest();

  await ctx.owner().act('conversation.post', { text: 'Morning' });
  await ctx.owner().act('conversation.post', { text: 'Lunch at one' });

  const events = await readLogEvents(ctx.store);

  expect(
    events.map((event) => event.kind).filter((kind) => !kind.startsWith('kernel.')),
  ).toStrictEqual(['threads.opened', 'threads.delivered', 'threads.delivered']);
});
