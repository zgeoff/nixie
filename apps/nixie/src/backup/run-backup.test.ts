import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, linkSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostContract } from '@heynixie/contract/host';
import { requestBackup } from '@heynixie/local-server';
import { checkDataFile, openSqliteStore, writeBackup } from '@heynixie/store-sqlite';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { runBackup } from './run-backup.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-backup-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'nixie.db');
  const socketPath = `${dataPath}.host.sock`;
  const lines: string[] = [];

  // A stopped store at the data path, which a backup that fell back would copy.
  const opened = await openSqliteStore(dataPath, { log: () => {} });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  await opened.store.close();

  return {
    folder,
    dataPath,
    socketPath,
    lines,
    backup: (to: string, hostDeadlineMs: number) =>
      runBackup({
        to: join(folder, to),
        dataPath,
        filesDir: null,
        backupDir: null,
        rootKeyPath: null,
        socketPath,
        print: (line) => {
          lines.push(line);
        },
        requestBackup: (named, deadlineMs) => requestBackup(socketPath, fetch, named, deadlineMs),
        hostDeadlineMs,
        clock: { now: () => 5000, sleep: () => Promise.resolve() },
        ids: systemIDs,
        checkFile: checkDataFile,
        openStore: (path) => openSqliteStore(path, { log: () => {} }),
        writeBackup,
      }),
    readHasFile: (name: string) => existsSync(join(folder, name)),
  };
}

test('it refuses to back up a stopped store with a second hard link, and says to remove the other link', async () => {
  const ctx = await setupTest();

  linkSync(ctx.dataPath, join(ctx.folder, 'other-name.db'));

  const code = await ctx.backup('saved', 50);

  expect({ code, lines: ctx.lines, hasBackup: ctx.readHasFile('saved') }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused store-hard-linked: .* has a second hard link; remove the other link, so only the store's own path names the file, then try again$/u,
      ),
    ],
    hasBackup: false,
  });
});

test('it refuses a backup that a running nixie took on and did not finish within the deadline, and writes nothing', async () => {
  const ctx = await setupTest();

  const implementer = implement(hostContract);

  // A host that answers its ping, then never answers the backup it was asked for.
  const handler = new RPCHandler(
    implementer.router({
      health: implementer.health.handler(() => ({ status: 'ready', parts: [] })),
      issueCode: implementer.issueCode.handler(() => ({ code: 'unused', expiresAtMs: 0 })),
      ping: implementer.ping.handler(() => ({})),
      backup: implementer.backup.handler(() => new Promise<never>(() => {})),
      stageBackup: implementer.stageBackup.handler(() => ({ kind: 'staging' })),
      listSessions: implementer.listSessions.handler(() => ({ kind: 'done', value: [] })),
      renameSession: implementer.renameSession.handler(() => ({ kind: 'done', value: null })),
      listPasskeys: implementer.listPasskeys.handler(() => ({ kind: 'done', value: [] })),
      revokePasskey: implementer.revokePasskey.handler(() => ({
        kind: 'done',
        value: { endedAtMs: 0 },
      })),
      exportLog: implementer.exportLog.handler(() => ({ kind: 'asked' })),
      act: implementer.act.handler(() => ({ kind: 'asked' })),
    }),
  );

  const answerRequest = async (request: Request): Promise<Response> => {
    const result = await handler.handle(request, { prefix: '/rpc' });

    return result.matched ? result.response : new Response('not found', { status: 404 });
  };

  const host = Bun.serve({ unix: ctx.socketPath, fetch: answerRequest });

  onTestFinished(async () => {
    await host.stop(true);
  });

  const code = await ctx.backup('saved', 50);

  expect({
    code,
    lines: ctx.lines,
    hasBackup: ctx.readHasFile('saved'),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused unfinished: the nixie running at .* took the backup on, but did not finish it within 1 s; this command changed nothing/u,
      ),
    ],
    hasBackup: false,
  });
});
