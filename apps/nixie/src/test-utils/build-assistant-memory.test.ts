import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from './build-assistant-memory.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([], { isStoreInMemory: true });

  return { nixie: testHost.nixie };
}

test('it writes a memory as the assistant, which you then read', async () => {
  const ctx = await setupTest();

  await buildAssistantMemory(ctx.nixie).act('memory.remember', {
    text: 'Likes jazz',
    gist: 'a taste',
    topic: 'Music',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  const listed = await ctx.nixie.you.act('memory.list', { state: 'active' });

  expect(listed).toMatchObject({ kind: 'done', value: { total: 1 } });
});
