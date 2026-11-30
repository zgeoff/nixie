import { expect, onTestFinished, test } from 'bun:test';
import { startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import { createTestClient, sendClientMessage, startE2ENixie } from '@heynixie/server/test-utils';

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

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  return { nixie, api };
}

test('it offers the model the coding tools when the config has a coding section', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-6CD3' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-9CD4' }, 'Plum-reply-6CD3', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = request?.body?.tools?.map((tool) => tool.name) ?? [];

  expect(tools).toContain('mcp__nixie__coding_start');
});

test('it reports coding among the features that nixie.read reports when the config has a coding section', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.nixie.read();

  expect(read.features).toContain('coding');
});
