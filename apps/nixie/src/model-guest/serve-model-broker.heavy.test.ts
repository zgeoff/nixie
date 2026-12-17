import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CREDENTIAL_STAND_IN } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import { waitFor } from '@zgeoff/testing';
import { serveModelBroker } from './serve-model-broker.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'model-broker-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'broker.sock');

  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  return {
    socketPath,
    serveModelBroker: async () => {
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
        send: api.send,
        socketPath,
      });

      onTestFinished(broker.stop);
    },
    sendAsGuest: () =>
      fetch('http://127.0.0.1:8901/anthropic/v1/messages', {
        unix: socketPath,
        method: 'POST',
        headers: { 'x-api-key': CREDENTIAL_STAND_IN },
        body: '{}',
      }),
  };
}

test('it serves again on the socket path that a killed broker left behind', async () => {
  const ctx = await setupTest();

  const holder = Bun.spawn([
    process.execPath,
    '-e',
    'require("node:net").createServer().listen(process.argv[1]); setInterval(() => {}, 1000)',
    ctx.socketPath,
  ]);

  onTestFinished(() => {
    holder.kill('SIGKILL');
  });

  await waitFor(() => stat(ctx.socketPath));

  holder.kill('SIGKILL');

  await holder.exited;

  await ctx.serveModelBroker();

  const answer = await ctx.sendAsGuest();

  expect(answer.status).toBe(200);
});
