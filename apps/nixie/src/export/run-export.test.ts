import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostContract } from '@heynixie/contract/host';
import type { ExportAnswer } from '@heynixie/contract/host';
import { requestExport } from '@heynixie/local-server';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { runExport } from './run-export.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-run-export-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const socketPath = join(folder, 'nixie.db.host.sock');
  const lines: string[] = [];

  return {
    folder,
    socketPath,
    lines,

    // A host that answers its ping, and an export with what the test gives.
    serveHost: (answerExport: (path: string) => Promise<ExportAnswer>) => {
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
          exportLog: implementer.exportLog.handler((call) => answerExport(call.input.path)),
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
    runExport: (hostDeadlineMs = 60_000) =>
      runExport({
        to: join(folder, 'log.db'),
        socketPath,
        print: (line) => {
          lines.push(line);
        },
        requestExport: (path) => requestExport(socketPath, fetch, path, hostDeadlineMs),
      }),
  };
}

test('it says what the file holds, what is missing from it and who can read it', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => Promise.resolve({ kind: 'written', events: 12, gaps: 3, withheld: 2 }));

  const code = await ctx.runExport();

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [
      `nixie wrote 12 events to ${join(ctx.folder, 'log.db')}, with each text decrypted.`,
      '3 texts are gaps, because their keys are gone or their events are damaged.',
      '2 texts are left out, because they hold a secret or may hold one.',
      'The file holds your whole log in clear text and is readable by its owner only.',
    ],
  });
});

test('it refuses when no nixie runs, and says to start it first', async () => {
  const ctx = setupTest();

  const code = await ctx.runExport();

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`],
  });
});

test('it says that nixie asks in the web app when your rules ask', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => Promise.resolve({ kind: 'asked' }));

  const code = await ctx.runExport();

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      `refused asked: your rules ask before an export, so nixie asks you in the web app; approve it there, and nixie writes ${join(ctx.folder, 'log.db')}`,
    ],
  });
});

test('it prints the reason of a refusal', async () => {
  const ctx = setupTest();

  ctx.serveHost(() =>
    Promise.resolve({
      kind: 'refused',
      reason: 'denied',
      detail: 'the rule no exports refuses it',
    }),
  );

  const code = await ctx.runExport();

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: ['refused denied: the rule no exports refuses it'],
  });
});

test('it says that nixie answered and failed when the host sends an error', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => Promise.reject(new Error('the shed is locked')));

  const code = await ctx.runExport();

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: ['refused failed: nixie answered Internal Server Error'],
  });
});

test('it says that the export goes on when it outlasts the deadline', async () => {
  const ctx = setupTest();

  ctx.serveHost(() => new Promise<never>(() => {}));

  const code = await ctx.runExport(50);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      `refused unfinished: nixie took the export on, and still runs it; ${join(ctx.folder, 'log.db')} is the whole export once it exists, so look for it later`,
    ],
  });
});

test('it says that nixie stopped when the host goes away during the export', async () => {
  const ctx = setupTest();
  const isAsked = Promise.withResolvers<void>();

  const host = ctx.serveHost(() => {
    isAsked.resolve();

    return new Promise<never>(() => {});
  });

  const running = ctx.runExport();

  await isAsked.promise;

  await host.stop();

  const code = await running;

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused cut-off: nixie stopped answering before the export/u)],
  });
});
