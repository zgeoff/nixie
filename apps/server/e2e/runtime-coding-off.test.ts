import { expect, test } from 'bun:test';
import { createTestClient, sendClientMessage, startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  // a config with no coding section
  const nixie = await startE2ENixie({});

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  return { nixie, api };
}

test('it offers the model no coding tool when the config has no coding section', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-5CD1' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-8CD2' }, 'Plum-reply-5CD1', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = request?.body?.tools?.map((tool) => tool.name) ?? [];

  expect({
    hasConversationTool: tools.includes('mcp__nixie__task_start'),
    offered: tools.filter((name) => name.includes('coding_')),
  }).toStrictEqual({ hasConversationTool: true, offered: [] });
});

test('it leaves coding out of the features that nixie.read reports when the config has no coding section', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.nixie.read();

  expect(read.features).not.toContain('coding');
});
