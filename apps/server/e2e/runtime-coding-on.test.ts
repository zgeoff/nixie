import { expect, onTestFinished, test } from 'bun:test';
import { startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import {
  collectOfferedToolNames,
  createTestClient,
  seedCodingApproval,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest() {
  const gateway = startFakeATCGateway({ token: 'atcs_token-value' });

  onTestFinished(() => gateway.stop());

  // a config with a coding section, whose token is a connector credential
  const nixie = await startE2ENixie({
    atcURL: gateway.url,
    extraConfig: [
      'coding:',
      '  atc:',
      '    url: https://atc.example.test',
      '    principal: service:nixie',
      '    token: deployment:atc_token',
      '    targets:',
      '      - { daemon: cloud, target: cloud }',
      '    defaultTarget: cloud/cloud',
    ],
    extraSecrets: ['connector_credentials:', '  atc_token: atcs_token-value'],
  });

  return {
    nixie,
    start: async () => {
      const server = nixie.harness.start();

      return { server, api: await createTestClient(server) };
    },
  };
}

test('it offers the model the coding tools when the config has a coding section', async () => {
  const ctx = await setupTest();
  const running = await ctx.start();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-6CD3' });

  await sendClientMessage(running.api.client, { text: 'Quince-message-9CD4' }, 'Plum-reply-6CD3', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  expect(tools).toContain('mcp__nixie__coding_start');
});

test('it reports coding among the features that nixie.read reports when the config has a coding section', async () => {
  const ctx = await setupTest();
  const running = await ctx.start();
  const read = await running.api.client.nixie.read();

  expect(read.features).toContain('coding');
});

test('it names the coding session in the approval chain of a coding task when the config has a coding section', async () => {
  const ctx = await setupTest();
  const seed = await seedCodingApproval(ctx.nixie);
  const running = await ctx.start();
  const listed = await running.api.client.approvals.listItems();

  const item = listed.items.find((entry) => entry.proposal.shortID === seed.proposalShortID);

  expect(item?.chain.map((step) => ({ kind: step.kind, label: step.label }))).toStrictEqual([
    { kind: 'message', label: 'Message' },
    { kind: 'coding', label: 'Coding session' },
  ]);
});

test('it returns a proposal before creating a coding task on an unknown host', async () => {
  const ctx = await setupTest();
  const running = await ctx.start();

  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__coding_start',
        input: {
          name: 'Graph tests',
          brief: 'Check the graph tests.',
          repo: { url: 'https://example.org/graph.git', ref: 'main' },
        },
      },
    },
    { text: 'I asked to start the graph check.' },
  );

  await sendClientMessage(
    running.api.client,
    { text: 'Check the graph.' },
    'I asked to start the graph check.',
    {
      timeoutMs: 30_000,
    },
  );

  const listed = await running.api.client.approvals.listItems();
  const tasks = await running.api.client.tasks.list({});

  const [item] = listed.items;

  expect(listed.items).toHaveLength(1);
  expect(tasks.tasks.filter((task) => task.runner === 'atc')).toStrictEqual([]);

  expect(JSON.stringify(ctx.nixie.model.requests)).toInclude(
    item?.proposal.shortID ?? 'missing proposal',
  );
});
