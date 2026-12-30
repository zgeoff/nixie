import { expect, onTestFinished, test } from 'bun:test';
import { createTestCertificate } from '@heynixie/network/test-utils';
import { startToolServer } from './start-tool-server.ts';

async function setupTest() {
  const tls = await createTestCertificate(['localhost']);

  const server = startToolServer({ tls, port: 0 });

  onTestFinished(server.stop);

  return {
    server,
    request: async (path: string, method: string) => {
      const answer = await fetch(new URL(path, server.origin), { method, tls: { ca: tls.cert } });

      return { status: answer.status, text: await answer.text() };
    },
    listTools: async () => {
      const answer = await fetch(server.url, {
        method: 'POST',
        headers: { authorization: 'Bearer a-made-up-token' },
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

test.each([
  ['GET', '/.well-known/oauth-protected-resource/mcp'],
  ['GET', '/.well-known/oauth-authorization-server'],
  ['POST', '/token'],
] as const)('it refuses %s %s while off', async (method, path) => {
  const ctx = await setupTest();

  ctx.server.update('off');

  const answer = await ctx.request(path, method);

  expect(answer).toStrictEqual({ status: 503, text: 'closed' });
});
