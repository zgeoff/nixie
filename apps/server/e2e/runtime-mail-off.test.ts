import { expect, test } from 'bun:test';
import { createTestClient, startE2ENixie } from '@heynixie/server/test-utils';
import { z } from 'zod';

test('it registers no mail tool and reports mail off when the config has no mail section', async () => {
  const nixie = await startE2ENixie({});

  const server = nixie.harness.start();

  const api = await createTestClient(server);
  const reply = await server.request('readRegisteredTools', null);
  const read = await api.client.nixie.read();

  const names = z.array(z.string()).parse(reply);

  expect({
    hasConversationTool: names.includes('task.start'),
    mailTools: names.filter((name) => name.startsWith('mail.')),
    isMailOn: read.features.includes('mail'),
  }).toStrictEqual({ hasConversationTool: true, mailTools: [], isMailOn: false });
});

test('it registers the mail tools and reports mail on when the config has a mail section, so the check above can fail', async () => {
  const nixie = await startE2ENixie({
    extraConfig: ['mail:', '  address: assistant@nixie.example.org'],
  });

  const server = nixie.harness.start();

  const api = await createTestClient(server);
  const reply = await server.request('readRegisteredTools', null);
  const read = await api.client.nixie.read();

  const names = z.array(z.string()).parse(reply);

  expect({
    hasConversationTool: names.includes('task.start'),
    mailTools: names.filter((name) => name.startsWith('mail.')).toSorted(),
    isMailOn: read.features.includes('mail'),
  }).toStrictEqual({
    hasConversationTool: true,
    mailTools: expect.arrayContaining(['mail.list', 'mail.read', 'mail.send']),
    isMailOn: true,
  });
});
