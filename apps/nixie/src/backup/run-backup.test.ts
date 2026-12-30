import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, linkSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostContract } from '@heynixie/contract/host';
import { listKeptInFolder } from '@heynixie/files';
import { requestBackup } from '@heynixie/local-server';
import { checkDataFile, openSqliteStore, writeBackup } from '@heynixie/store-sqlite';
import { openLockHolder } from '@heynixie/store-sqlite/test-utils';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { systemIDs } from '../start/system-ids.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { runBackup } from './run-backup.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-backup-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // A stopped store at the data path, which a backup that fell back would copy.
  const store = await writeInstalledStore(folder);

  const dataPath = store.dataPath;
  const socketPath = `${dataPath}.host.sock`;
  const lines: string[] = [];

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
        openStore: (path) => openSqliteStore(path, { log: () => {}, busyTimeoutMs: 20 }),
        writeBackup,
        listKeptFiles: listKeptInFolder,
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

test('it refuses as store-locked while another program locks the store, and says what may hold it', async () => {
  const ctx = await setupTest();

  onTestFinished(openLockHolder(ctx.dataPath, 'whole-store').close);

  const code = await ctx.backup('saved', 50);

  expect({
    code,
    lines: ctx.lines,
    hasBackup: ctx.readHasFile('saved'),
    hasPartial: ctx.readHasFile('saved.partial'),
  }).toStrictEqual({
    code: 1,
    lines: [
      `refused store-locked: ${ctx.dataPath} is locked by a nixie that did not answer at ${ctx.socketPath}, by a restore, or by another program, such as a database tool; try again once it has ended`,
    ],
    hasBackup: false,
    hasPartial: false,
  });
});

test('it backs up a stopped store while another program locks its writes', async () => {
  const ctx = await setupTest();

  onTestFinished(openLockHolder(ctx.dataPath, 'writes').close);

  const code = await ctx.backup('saved', 50);

  expect({
    code,
    lines: ctx.lines,
    hasBackup: ctx.readHasFile('saved'),
    hasPartial: ctx.readHasFile('saved.partial'),
  }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^backed up .*nixie\.db into .*saved; the copy took \d+ ms$/u),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
    hasBackup: true,
    hasPartial: false,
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
