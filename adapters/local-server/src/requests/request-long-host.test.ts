import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { hostContract } from '@heynixie/contract/host';
import type { ExportAnswer } from '@heynixie/contract/host';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { createTempDir } from '@zgeoff/testing/fs';
import { requestLongHost } from './request-long-host.ts';

function setupTest() {
  const socketPath = join(createTempDir('long-host').path, 'orchard.sock');

  return {
    serveHost: (answerExport: () => Promise<ExportAnswer>) => {
      const implementer = implement(hostContract);

      const handler = new RPCHandler(
        implementer.router({
          health: implementer.health.handler(() => ({ status: 'ready', parts: [] })),
          issueCode: implementer.issueCode.handler(() => ({ code: 'unused', expiresAtMs: 0 })),
          ping: implementer.ping.handler(() => ({})),
          backup: implementer.backup.handler(() => ({ kind: 'written', copyID: '', copyMs: 0 })),
          stageBackup: implementer.stageBackup.handler(() => ({ kind: 'staging' })),
          listSessions: implementer.listSessions.handler(() => ({ kind: 'done', value: [] })),
          renameSession: implementer.renameSession.handler(() => ({ kind: 'done', value: null })),
          listPasskeys: implementer.listPasskeys.handler(() => ({ kind: 'done', value: [] })),
          revokePasskey: implementer.revokePasskey.handler(() => ({
            kind: 'done',
            value: { endedAtMs: 0 },
          })),
          exportLog: implementer.exportLog.handler(answerExport),
          act: implementer.act.handler(() => ({ kind: 'asked' })),
        }),
      );

      const answerRequest = async (request: Request): Promise<Response> => {
        const result = await handler.handle(request, { prefix: '/rpc' });

        return result.matched ? result.response : new Response('not found', { status: 404 });
      };

      const host = Bun.serve({ unix: socketPath, fetch: answerRequest });

      onTestFinished(() => host.stop(true));

      return { stop: () => host.stop(true) };
    },
    request: (deadlineMs: number) =>
      requestLongHost({
        socketPath,
        send: fetch,
        deadlineMs,
        call: (client, signal) => client.exportLog({ path: '/orchard.db' }, { signal }),
      }),
  };
}

test('it gives what the host answered', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => Promise.resolve({ kind: 'asked' }));

  const requested = await ctx.request(60_000);

  expect(requested).toStrictEqual({ kind: 'answered', answer: { kind: 'asked' } });
});

test('it says that no nixie runs when there is no socket', async () => {
  const ctx = setupTest();

  const requested = await ctx.request(60_000);

  expect(requested).toStrictEqual({ kind: 'not-running', detail: 'no socket' });
});

test('it says that the host failed when it sends an error back', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => Promise.reject(new Error('the shed is locked')));

  const requested = await ctx.request(60_000);

  expect(requested).toStrictEqual({ kind: 'failed', detail: 'Internal Server Error' });
});

test('it says that the work goes on when it outlasts the deadline', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => new Promise<never>(() => {}));

  const requested = await ctx.request(50);

  expect(requested).toStrictEqual({ kind: 'unfinished' });
});

test('it says that the host was cut off when it goes away during the work', async () => {
  const ctx = setupTest();
  const isAsked = Promise.withResolvers<void>();

  const host = ctx.serveHost(() => {
    isAsked.resolve();

    return new Promise<never>(() => {});
  });

  const running = ctx.request(60_000);

  await isAsked.promise;

  await host.stop();

  const requested = await running;

  expect(requested).toStrictEqual({ kind: 'cut-off', detail: expect.any(String) });
});
