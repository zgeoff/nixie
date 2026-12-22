import { expect, test } from 'bun:test';
import {
  collectOfferedToolNames,
  createTestClient,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest() {
  // a config with no mcp section
  const nixie = await startE2ENixie({ isMcpOff: true });

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  return { nixie, api };
}

test('it offers the model no MCP tool when the config has no mcp section', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-5MC1' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-8MD2' }, 'Plum-reply-5MC1', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  expect({
    hasConversationTool: tools.includes('mcp__nixie__task_start'),
    offered: tools.filter((name) => name.includes('mcp_servers')),
  }).toStrictEqual({ hasConversationTool: true, offered: [] });
});

test('it offers the model the MCP servers tool when the config has an mcp section', async () => {
  const nixie = await startE2ENixie({});

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  nixie.model.addReplies({ text: 'Plum-reply-6ME3' });

  await sendClientMessage(api.client, { text: 'Quince-message-9MF4' }, 'Plum-reply-6ME3', {
    timeoutMs: 30_000,
  });

  const request = nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  expect(tools).toContain('mcp__nixie__mcp_list_servers');
});

test('it leaves mcp out of the features that nixie.read reports when the config has no mcp section', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.nixie.read();

  expect(read.features).not.toContain('mcp');
});

test('it reports mcp among the features that nixie.read reports when the config has an mcp section', async () => {
  const nixie = await startE2ENixie({});

  const server = nixie.harness.start();

  const api = await createTestClient(server);
  const read = await api.client.nixie.read();

  expect(read.features).toContain('mcp');
});

test('it answers mcp.listServers with FEATURE_OFF when the config has no mcp section', async () => {
  const ctx = await setupTest();

  await expect(ctx.api.client.mcp.listServers()).rejects.toMatchObject({
    code: 'FEATURE_OFF',
    data: { feature: 'mcp' },
  });
});

test('it answers mcp.connect with FEATURE_OFF when the config has no mcp section', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.api.client.mcp.connect({ server: 'notes', origin: 'https://notes.example.org' }),
  ).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'mcp' } });
});

test('it answers mcp.finishSignIn with FEATURE_OFF when the config has no mcp section', async () => {
  const ctx = await setupTest();

  await expect(
    ctx.api.client.mcp.finishSignIn({ state: 'state-1', code: 'code-1', error: null, iss: null }),
  ).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'mcp' } });
});

test('it answers mcp.readNotices with FEATURE_OFF when the config has no mcp section', async () => {
  const ctx = await setupTest();

  await expect(ctx.api.client.mcp.readNotices({ limit: 10 })).rejects.toMatchObject({
    code: 'FEATURE_OFF',
    data: { feature: 'mcp' },
  });
});
