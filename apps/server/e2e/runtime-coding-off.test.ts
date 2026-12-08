import { expect, test } from 'bun:test';
import {
  collectOfferedToolNames,
  createTestClient,
  seedCodingApproval,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest() {
  // a config with no coding section
  const nixie = await startE2ENixie({});

  return {
    nixie,
    start: async () => {
      const server = nixie.harness.start();

      return { server, api: await createTestClient(server) };
    },
  };
}

test('it offers the model no coding tool when the config has no coding section', async () => {
  const ctx = await setupTest();
  const running = await ctx.start();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-5CD1' });

  await sendClientMessage(running.api.client, { text: 'Quince-message-8CD2' }, 'Plum-reply-5CD1', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  expect({
    hasConversationTool: tools.includes('mcp__nixie__task_start'),
    offered: tools.filter((name) => name.includes('coding_')),
  }).toStrictEqual({ hasConversationTool: true, offered: [] });
});

test('it leaves coding out of the features that nixie.read reports when the config has no coding section', async () => {
  const ctx = await setupTest();
  const running = await ctx.start();
  const read = await running.api.client.nixie.read();

  expect(read.features).not.toContain('coding');
});

// The API has no procedure of its own for coding, so there is none to answer FEATURE_OFF. The
// approval chain is the one place that API output names a coding session.
test('it names the supervising task, and no coding session, in the approval chain of a coding task when the config has no coding section', async () => {
  const ctx = await setupTest();
  const seed = await seedCodingApproval(ctx.nixie);
  const running = await ctx.start();
  const listed = await running.api.client.approvals.listItems();

  const item = listed.items.find((entry) => entry.proposal.shortID === seed.proposalShortID);

  expect(item?.chain.map((step) => ({ kind: step.kind, label: step.label }))).toStrictEqual([
    { kind: 'message', label: 'Message' },
    { kind: 'task', label: 'Task' },
  ]);
});
