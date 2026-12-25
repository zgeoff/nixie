import { expect, onTestFinished, test } from 'bun:test';
import { createTestCertificate } from '@heynixie/network/test-utils';
import { startToolServer } from './start-tool-server.ts';

async function setupTest() {
  const tls = await createTestCertificate(['localhost']);

  const server = startToolServer({ tls, port: 0 });

  onTestFinished(server.stop);

  return {
    server,
    listTools: async () => {
      const answer = await fetch(server.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${server.token}` },
        body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
        tls: { ca: tls.cert },
      });

      return { status: answer.status, text: await answer.text() };
    },
  };
}

test('it lists its tools to a caller with the token', async () => {
  const ctx = await setupTest();
  const listed = await ctx.listTools();

  expect(listed).toStrictEqual({ status: 200, text: expect.stringContaining('read_beds') });
});

test('it answers an error while it is off', async () => {
  const ctx = await setupTest();

  ctx.server.update('off');

  const listed = await ctx.listTools();

  expect(listed).toStrictEqual({ status: 503, text: 'closed' });
});

test('it lists other tools once they changed, also from off', async () => {
  const ctx = await setupTest();

  ctx.server.update('off');
  ctx.server.update('changed');

  const listed = await ctx.listTools();

  expect(listed).toStrictEqual({ status: 200, text: expect.stringContaining('open_vents') });
});
