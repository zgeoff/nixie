import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CREDENTIAL_STAND_IN } from '@heynixie/model-provider';
import type { SendRequest } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { serveModelBroker } from './serve-model-broker.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'model-broker-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'broker.sock');

  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  return {
    api,
    socketPath,
    serveModelBroker: async (send: SendRequest = api.send) => {
      const broker = await serveModelBroker({
        profile: {
          api: 'anthropic-messages',
          model: 'claude-haiku-5-5',
          baseURL: 'https://models.example.test/anthropic',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        readSecret: () => Promise.resolve('garden-secret-key'),
        send,
        socketPath,
      });

      onTestFinished(broker.stop);

      return broker;
    },

    // Leaves the socket file of a listener that is gone, as a killed broker does. A closing listener
    // removes only the path it listened on, so the moved file stays.
    writeStaleSocket: async () => {
      const boundPath = join(folder, 'bound.sock');
      const listener = createServer();
      const listening = Promise.withResolvers<void>();

      listener.listen(boundPath, listening.resolve);

      await listening.promise;
      await rename(boundPath, socketPath);

      const closed = Promise.withResolvers<void>();

      listener.close(() => {
        closed.resolve();
      });

      await closed.promise;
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

test("it cuts the guest's answer when the provider's compressed error is cut short", async () => {
  const ctx = await setupTest();

  const whole = gzipSync('{"type":"error","error":{"message":"prompt is too long"}}');

  const provider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(new Uint8Array(whole.subarray(0, -20)), {
        status: 400,
        headers: { 'content-encoding': 'gzip' },
      }),
  });

  onTestFinished(() => provider.stop(true));

  await ctx.serveModelBroker((_url, init) => fetch(provider.url, init));

  const readAnswer = async () => {
    const answer = await ctx.sendAsGuest({});

    return answer.text();
  };

  await expect(readAnswer()).rejects.toThrow();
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

test('it serves again on the socket path that a killed broker left behind', async () => {
  const ctx = await setupTest();

  await ctx.writeStaleSocket();
  await ctx.serveModelBroker();

  const answer = await ctx.sendAsGuest({});

  expect(answer.status).toBe(200);
});
