import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderProfile } from '@heynixie/model-provider';
import { CREDENTIAL_STAND_IN } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { waitFor } from '@zgeoff/testing';
import { serveModelBroker } from './serve-model-broker.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'model-broker-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'broker.sock');
  const keyPath = join(folder, 'model-key');

  await Bun.write(keyPath, 'garden-secret-key');

  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://models.example.test/anthropic',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  return {
    api,
    folder,
    socketPath,
    serveModelBroker: async () => {
      const broker = await serveModelBroker({
        profile,
        readSecret: () => Bun.file(keyPath).text(),
        send: api.send,
        socketPath,
      });

      onTestFinished(broker.stop);

      return broker;
    },
    sendAsGuest: (headers: Record<string, string>) =>
      fetch('http://127.0.0.1:8901/anthropic/v1/messages', {
        unix: socketPath,
        method: 'POST',
        headers: { 'x-api-key': CREDENTIAL_STAND_IN, ...headers },
        body: '{}',
      }),
  };
}

test("it sends the provider no host or hop-by-hop header of the guest's", async () => {
  const ctx = await setupTest();

  await ctx.serveModelBroker();

  const answer = await ctx.sendAsGuest({
    host: '127.0.0.1:8901',
    connection: 'keep-alive',
    'keep-alive': 'timeout=5',
    'proxy-authorization': 'Basic Z3Vlc3Q6Z3Vlc3Q=',
    'anthropic-version': '2023-06-01',
  });

  await answer.text();

  expect(
    ctx.api.requests.map((request) => ({
      host: request.headers['host'] ?? null,
      connection: request.headers['connection'] ?? null,
      keepAlive: request.headers['keep-alive'] ?? null,
      proxyAuthorization: request.headers['proxy-authorization'] ?? null,
      version: request.headers['anthropic-version'],
    })),
  ).toStrictEqual([
    {
      host: null,
      connection: null,
      keepAlive: null,
      proxyAuthorization: null,
      version: '2023-06-01',
    },
  ]);
});

test('it serves again on the socket path that a killed broker left behind', async () => {
  const ctx = await setupTest();

  const holder = Bun.spawn([
    process.execPath,
    '-e',
    'require("node:net").createServer().listen(process.argv[1]); setInterval(() => {}, 1000)',
    ctx.socketPath,
  ]);

  onTestFinished(() => holder.kill('SIGKILL'));

  await waitFor(() => stat(ctx.socketPath));

  holder.kill('SIGKILL');

  await holder.exited;

  await ctx.serveModelBroker();

  const answer = await ctx.sendAsGuest({});

  expect(answer.status).toBe(200);
});

test('it refuses to serve on a path that holds a file other than a socket', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.socketPath, 'a seed list');

  await expect(ctx.serveModelBroker()).rejects.toThrow('is no socket');
});

test('it refuses to serve on a socket that another broker still answers on', async () => {
  const ctx = await setupTest();

  await ctx.serveModelBroker();

  await expect(ctx.serveModelBroker()).rejects.toThrow('another model broker answers on');
});
