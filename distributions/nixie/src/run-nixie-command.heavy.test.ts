import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { runNixieCommand } from './run-nixie-command.ts';
import { startNixie } from './start-nixie.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const dataPath = join(folder, 'nixie.db');
  const env = { NIXIE_DATA_PATH: dataPath, NIXIE_ROOT_KEY_PATH: rootKeyPath };
  const lines: string[] = [];
  const crashChild = join(import.meta.dir, 'test-utils', 'run-crash-child.ts');

  const setReminderAndStop = async (text: string) => {
    const host = await startNixie({ dataPath, rootKeyPath });

    invariant(host.kind === 'running', 'the host did not start');

    const owner = host.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const set = await host
      .client(owner)
      .call('reminders.set', { text, dueAtMs: Date.now() + 3_600_000 });

    invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

    await host.stop();

    return set.value.reminderID;
  };

  // Forgets the reminder in a child whose store never scrubs, so the erased bytes stay on disk.
  const forgetThenCrash = async (reminderID: string) => {
    const child = Bun.spawn(
      ['bun', crashChild, 'forget-then-die', dataPath, rootKeyPath, String(Date.now()), reminderID],
      { stdout: 'pipe' },
    );

    await child.exited;
  };

  // Holds a read on the store from a second connection, as a backup or inspection tool would.
  const openReader = () => {
    const reader = openBusyReader(dataPath);

    onTestFinished(() => {
      reader.release();
    });
  };

  return {
    lines,
    setReminderAndStop,
    forgetThenCrash,
    openReader,
    run: (argv: readonly string[], stopRequested: Promise<void>) =>
      runNixieCommand({
        argv,
        env,
        print: (line) => {
          lines.push(line);
        },
        stopRequested,
      }),
    runMain: (argv: readonly string[]) =>
      Bun.spawn(['bun', join(import.meta.dir, 'main.ts'), ...argv], {
        env: { ...process.env, ...env },
        stdout: 'pipe',
        timeout: 30_000,
      }),
    socketPath: `${dataPath}.host.sock`,
  };
}

test('it starts an installed store, stops on SIGTERM and exits 0', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const child = ctx.runMain(['start']);
  const reader = child.stdout.getReader();

  const first = await reader.read();

  child.kill('SIGTERM');

  const code = await child.exited;

  const rest = await new Response(
    new ReadableStream({
      pull: async (controller) => {
        const chunk = await reader.read();

        if (chunk.done) {
          controller.close();

          return;
        }

        controller.enqueue(chunk.value);
      },
    }),
  ).text();

  expect({ code, output: new TextDecoder().decode(first.value) + rest }).toStrictEqual({
    code: 0,
    output: expect.stringMatching(
      /^warning: no rules are in force[^\n]*\nrunning [0-9a-f-]{36}\nstopped; closed .*store/u,
    ),
  });
});

test('it prints an operator code from a running nixie process, and refuses once that process stops', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const host = ctx.runMain(['start']);

  await host.stdout.getReader().read();

  const asked = ctx.runMain(['enrol-code']);

  const askedCode = await asked.exited;

  const askedText = await new Response(asked.stdout).text();

  host.kill('SIGTERM');

  const hostCode = await host.exited;

  const late = ctx.runMain(['enrol-code']);

  const lateCode = await late.exited;

  const lateText = await new Response(late.stdout).text();

  expect({ askedCode, askedText, hostCode, lateCode, lateText }).toStrictEqual({
    askedCode: 0,
    askedText: expect.stringMatching(/^enrolment code [A-Z0-9-]+, works once until \d{4}-/u),
    hostCode: 0,
    lateCode: 1,
    lateText: expect.stringMatching(/^refused not-running: no nixie answers at /u),
  });
});

test('it refuses an operator code as not-running when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();
  const socketPath = ctx.socketPath;

  // A process that listens on the socket and dies without closing it, as a crashed host does.
  const listener = Bun.spawn(
    [
      'bun',
      '-e',
      'Bun.listen({ unix: process.argv[1], socket: { data() {} } }); console.log("ready"); setInterval(() => {}, 1000);',
      socketPath,
    ],
    { stdout: 'pipe' },
  );

  await listener.stdout.getReader().read();

  listener.kill('SIGKILL');

  await listener.exited;

  const isLeft = existsSync(socketPath);

  const code = await ctx.run(['enrol-code'], Promise.resolve());

  expect({ isLeft, code, lines: ctx.lines }).toStrictEqual({
    isLeft: true,
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused not-running: no nixie answers at .*host\.sock; run nixie start first$/u,
      ),
    ],
  });
});

test('it gives up on a socket that never answers, and says no nixie answers', async () => {
  const ctx = setupTest();

  // A listener that takes the connection and never replies, as a hung process would.
  const silent = Bun.listen({ unix: ctx.socketPath, socket: { data: () => void 0 } });

  onTestFinished(() => {
    silent.stop(true);
  });

  const startedAtMs = Date.now();

  const code = await ctx.run(['enrol-code'], Promise.resolve());

  expect({ code, lines: ctx.lines, isBounded: Date.now() - startedAtMs < 10_000 }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused not-running: no nixie answers at /u)],
    isBounded: true,
  });
});

test('it reports cleanup pending and exits 1 when a reader blocks the scrub until stop', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const reminderID = await ctx.setReminderAndStop('quartz-heron-4471');

  await ctx.forgetThenCrash(reminderID);

  ctx.openReader();

  const code = await ctx.run(['start'], Promise.resolve());

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    last: expect.stringMatching(/^cleanup pending: forgotten bytes may remain in /u),
  });
});
