import { expect, test } from 'bun:test';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from './build-assistant-memory.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }], { isStoreInMemory: true });

  return { nixie: testHost.nixie, openThread: testHost.openThread };
}

test('it writes a memory as the assistant, which you then read', async () => {
  const ctx = await setupTest();
  const thread = await ctx.openThread();

  await buildAssistantMemory(ctx.nixie, thread).act('memory.remember', {
    text: 'Likes jazz',
    gist: 'a taste',
    topic: 'Music',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: thread.inboxID }],
  });

  const listed = await ctx.nixie.you.act('memory.list', { state: 'active' });

  expect(listed).toMatchObject({ kind: 'done', value: { total: 1 } });
});
