import { expect, test } from 'bun:test';
import {
  collectOfferedToolNames,
  createTestClient,
  makeHasTool,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest(extraConfig: string[]) {
  const nixie = await startE2ENixie({ extraConfig });

  const server = nixie.harness.start();

  return { nixie, api: await createTestClient(server) };
}

test('it completes an allowed send through the configured mailbox', async () => {
  const ctx = await setupTest(['mail:', '  address: assistant@nixie.example.org']);

  const when = makeHasTool('mcp__nixie__mail_send');

  await ctx.nixie.waitForQueueCheck();
  await ctx.nixie.markKnownPlace('desk@museum.example.org');

  ctx.nixie.model.addReplies(
    {
      when,
      toolUse: {
        name: 'mcp__nixie__mail_send',
        input: { to: ['desk@museum.example.org'], subject: 'Maps', text: 'Please hold the map.' },
      },
    },
    { when, text: 'I sent the request.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Ask the museum to hold the map.' },
    'I sent the request.',
  );

  const outcome = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'mail.send',
  );

  expect(outcome.payload['status']).toBe('done');
});

test('it offers the model no mail tool and reports mail off when the config has no mail section', async () => {
  const ctx = await setupTest([]);

  ctx.nixie.model.addReplies({ text: 'Plum-reply-7AB1' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-2AB2' }, 'Plum-reply-7AB1', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  const read = await ctx.api.client.nixie.read();

  expect({
    hasConversationTool: tools.includes('mcp__nixie__task_start'),
    offered: tools.filter((name) => name.startsWith('mcp__nixie__mail_')),
    isMailOn: read.features.includes('mail'),
  }).toStrictEqual({ hasConversationTool: true, offered: [], isMailOn: false });
});

test('it offers the model the mail tools and reports mail on when the config has a mail section', async () => {
  const ctx = await setupTest(['mail:', '  address: assistant@nixie.example.org']);

  ctx.nixie.model.addReplies({ text: 'Plum-reply-7AB3' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-2AB4' }, 'Plum-reply-7AB3', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  const read = await ctx.api.client.nixie.read();

  expect({
    offered: tools.filter((name) => name.startsWith('mcp__nixie__mail_')).toSorted(),
    isMailOn: read.features.includes('mail'),
  }).toStrictEqual({
    offered: expect.arrayContaining([
      'mcp__nixie__mail_list',
      'mcp__nixie__mail_read',
      'mcp__nixie__mail_send',
    ]),
    isMailOn: true,
  });
});
