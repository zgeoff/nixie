import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { runSmallCommand } from './run-small-command.ts';
import type { SmallCommandIO } from './run-small-command.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'small-command-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'small.db');
  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const lines: string[] = [];
  const stop = Promise.withResolvers<void>();
  const io = { clock: manualClock(Date.UTC(2031, 2, 3, 9)), ids: createTestIDs() };

  return {
    folder,
    dataPath,
    clock: io.clock,
    lines,
    stop: stop.resolve,
    run: (
      command: string,
      env: Readonly<Record<string, string>> = {},
      parts: Partial<Pick<SmallCommandIO, 'clock' | 'ids' | 'print'>> = {},
    ) =>
      runSmallCommand({
        ...io,
        fetch,
        argv: [command],
        env: { SMALL_DATA_PATH: dataPath, SMALL_ROOT_KEY_PATH: rootKeyPath, ...env },
        print: (line) => {
          lines.push(line);
        },
        stopRequested: stop.promise,
        ...parts,
      }),
  };
}

test('it starts on an installed store, and exits 0 once it is asked to stop', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const running = ctx.run('start');

  await waitFor(() => {
    expect(ctx.lines).toContain(`running ${ctx.dataPath}`);
  });

  ctx.stop();

  const code = await running;

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [`installed ${ctx.dataPath}`, `running ${ctx.dataPath}`],
  });
});

test('it serves the web on the port in its settings, and says where', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const running = ctx.run('start', { SMALL_PORT: '0' });

  const line = await waitFor(() => {
    const serving = ctx.lines.find((candidate) => candidate.startsWith('serving '));

    expect(serving).toBeDefined();

    return serving;
  });

  const answered = await fetch(`${String(line).slice('serving '.length)}/rpc/operations/list`, {
    method: 'POST',
  });

  ctx.stop();

  await running;

  // an API that knows no caller, and no page
  expect(answered.status).toBe(403);
});

test('it stages a backup in the folder in its settings', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const running = ctx.run('start', { SMALL_BACKUP_DIR: join(ctx.folder, 'backups') });

  await waitFor(() => {
    expect(ctx.lines).toSatisfyAny((line: string) => line.includes('backups.staged'));
  });

  ctx.stop();

  await running;

  expect(readdirSync(join(ctx.folder, 'backups'))).toContain('000000000001');
});

test.each(['70000', '08080', '8080 '])('it refuses %p as a port', async (port) => {
  const ctx = setupTest();

  const code = await ctx.run('start', { SMALL_PORT: port });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: ['refused bad-setting: SMALL_PORT must be a port number'],
  });
});

test('it prints a sign-in code that lasts 15 minutes', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const code = await ctx.run('enrol-code');

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(
      /^enrolment code \S+, works once until 2031-03-03T09:15:00\.000Z$/u,
    ),
  });
});

test('it prints a sign-in code while a start runs', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const running = ctx.run('start');

  await waitFor(() => {
    expect(ctx.lines).toContain(`running ${ctx.dataPath}`);
  });

  const code = await ctx.run('enrol-code');

  const line = ctx.lines.at(-1);

  ctx.stop();

  await running;

  expect({ code, line }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(
      /^enrolment code \S+, works once until 2031-03-03T09:15:00\.000Z$/u,
    ),
  });
});

test('it refuses to start where nothing is installed', async () => {
  const ctx = setupTest();

  const code = await ctx.run('start');

  expect({ code, lines: ctx.lines, made: existsSync(ctx.dataPath) }).toStrictEqual({
    code: 1,
    lines: [`refused not-installed: no store at ${ctx.dataPath}; run the install first`],
    made: false,
  });
});

test('it refuses a misspelt setting before it makes a store, and prints no value', async () => {
  const ctx = setupTest();

  const code = await ctx.run('install', { SMALL_DATA_PAHT: '/srv/letters.db' });

  expect({ code, lines: ctx.lines, made: existsSync(ctx.dataPath) }).toStrictEqual({
    code: 1,
    lines: [
      'refused unknown-setting: nixie reads no setting named SMALL_DATA_PAHT. Did you mean SMALL_DATA_PATH?',
    ],
    made: false,
  });
});

test('it still prints a sign-in code past a misspelt setting', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const code = await ctx.run('enrol-code', { SMALL_DATA_PAHT: '/srv/letters.db' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [
      `installed ${ctx.dataPath}`,
      'refused unknown-setting: nixie reads no setting named SMALL_DATA_PAHT. Did you mean SMALL_DATA_PATH?',
      expect.stringMatching(/^enrolment code /u),
    ],
  });
});

test('it prints how to run it for a command it does not know', async () => {
  const ctx = setupTest();

  const code = await ctx.run('serve');

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      'usage: install | start | enrol-code, with SMALL_DATA_PATH and SMALL_ROOT_KEY_PATH set',
    ],
  });
});

test('it lets the store go when making the sign-in code throws', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const failed = await toSettledResult(
    ctx.run(
      'enrol-code',
      {},
      {
        ids: {
          ...createTestIDs(),
          bytes: () => {
            throw new Error('no more random bytes');
          },
        },
      },
    ),
  );

  const code = await ctx.run('enrol-code');

  expect({ failed, code }).toStrictEqual({
    failed: { status: 'rejected', reason: expect.any(Error) },
    code: 0,
  });
});

test('it prints the code and exits 1 when the store closes with a scrub left to do', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const reader = openBusyReader(ctx.dataPath);

  onTestFinished(() => {
    reader.release();
  });

  const code = await ctx.run('enrol-code');

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringContaining('"event":"kernel.stop_failed","level":"error","step":"scrub"'),
      expect.stringMatching(/^enrolment code /u),
      expect.stringMatching(/^stop left undone: scrub/u),
    ],
  });
});

test('it leaves no socket or lock after a start that throws once the host runs', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  const failed = await toSettledResult(
    ctx.run(
      'start',
      {},
      {
        print: () => {
          throw new Error('the output is closed');
        },
      },
    ),
  );

  const socket = existsSync(`${ctx.dataPath}.host.sock`);

  const code = await ctx.run('enrol-code');

  expect({ failed: failed.status, socket, code }).toStrictEqual({
    failed: 'rejected',
    socket: false,
    code: 0,
  });
});

test('it refuses a sign-in code that the policy gives no answer for in time', async () => {
  const ctx = setupTest();

  await ctx.run('install');

  // Ends the policy's 5 seconds at once.
  const clock = {
    ...ctx.clock,
    sleep: (delayMs: number, signal: AbortSignal) =>
      delayMs === 5000 ? Promise.resolve() : ctx.clock.sleep(delayMs, signal),
  };

  const code = await ctx.run('enrol-code', {}, { clock });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: 'refused failed: the code ended denied',
  });
});
