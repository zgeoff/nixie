import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { installNixie } from './install-nixie.ts';
import { startNixie } from './start-nixie.ts';
import type { NixieRunning } from './start-nixie.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-heavy-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  installNixie(config, { clock: manualClock(Date.UTC(2031, 0, 1)) });

  const crashChild = join(import.meta.dir, 'test-utils', 'run-crash-child.ts');
  const start = (atMs: number) => startNixie(config, { clock: manualClock(atMs) });

  const startHostAt = async (atMs: number) => {
    const started = await start(atMs);

    invariant(started.kind === 'running', 'the host did not start');

    return started;
  };

  const startRunningHostAt = async (atMs: number) => {
    const host = await startHostAt(atMs);

    onTestFinished(() => host.stop());

    const owner = host.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    return { host, client: host.client(owner) };
  };

  // Holds a read on the store from a second connection, as a backup or inspection tool would.
  const openReader = () => {
    const reader = openBusyReader(config.dataPath);
    const held = { isReleased: false };

    const release = () => {
      if (!held.isReleased) {
        held.isReleased = true;

        reader.release();
      }
    };

    onTestFinished(release);

    return { release };
  };

  const waitForCleanup = (host: NixieRunning) =>
    waitFor(
      () => {
        const cleanup = host.cleanup();

        invariant(cleanup.kind === 'clean', `the scrub of ${config.dataPath} is still pending`);

        return cleanup;
      },
      { label: 'the scrub after the forget' },
    );

  const setReminderAndStop = async (atMs: number, text: string) => {
    const host = await startHostAt(atMs);

    const owner = host.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const set = await host.client(owner).call('reminders.set', { text, dueAtMs: atMs + 600_000 });

    invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

    await host.stop();

    return set.value.reminderID;
  };

  // Runs a forget in a child whose store never scrubs, and lets the child kill itself before stop.
  const forgetThenCrash = async (atMs: number, reminderID: string) => {
    const child = Bun.spawn(
      [
        'bun',
        crashChild,
        'forget-then-die',
        config.dataPath,
        config.rootKeyPath,
        String(atMs),
        reminderID,
      ],
      { stdout: 'pipe' },
    );

    await child.exited;

    const output = await new Response(child.stdout).text();

    return { signal: child.signalCode, output };
  };

  // Starts nixie in a child and resolves with its first line once it holds the store.
  const holdStoreInChild = async (atMs: number) => {
    const child = Bun.spawn(
      ['bun', crashChild, 'hold', config.dataPath, config.rootKeyPath, String(atMs)],
      {
        stdout: 'pipe',
      },
    );

    onTestFinished(async () => {
      child.kill('SIGKILL');

      await child.exited;
    });

    const firstRead = await child.stdout.getReader().read();

    return { child, firstLine: new TextDecoder().decode(firstRead.value) };
  };

  // Reads the sealed payload of the reminder's set event, as bytes to look for in the store files.
  const readSealedPayload = (reminderID: string) => {
    const opened = openSqliteStore(config.dataPath);

    invariant(opened.kind === 'opened', 'the store did not open');

    const row = opened.store.transaction((sql) =>
      sql.get(
        "SELECT payload FROM events_log WHERE kind = 'reminders.set' AND subject_id = ?",
        reminderID,
      ),
    );

    opened.store.close();

    invariant(row?.['payload'] instanceof Uint8Array, 'the set event has no sealed payload');

    return Buffer.from(row['payload']).toString('latin1');
  };

  const readStoreBytes = () =>
    readdirSync(folder)
      .filter((name) => name.startsWith('nixie.db'))
      .map((name) => readFileSync(join(folder, name)).toString('latin1'))
      .join('');

  return {
    start,
    startHostAt,
    startRunningHostAt,
    setReminderAndStop,
    forgetThenCrash,
    holdStoreInChild,
    openReader,
    waitForCleanup,
    readSealedPayload,
    readStoreBytes,
  };
}

test('it leaves the forgotten sealed bytes on disk after a crash between the forget and any scrub', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const reminderID = await ctx.setReminderAndStop(startMs, 'otter-copper-2290');

  const sealed = ctx.readSealedPayload(reminderID);

  const crashed = await ctx.forgetThenCrash(startMs + 60_000, reminderID);

  expect(crashed).toStrictEqual({
    signal: 'SIGKILL',
    output: expect.stringContaining('"forgotten"'),
  });

  expect(ctx.readStoreBytes()).toContain(sealed);
});

test('it clears the forgotten sealed bytes at the next start after a crash between the forget and any scrub', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const reminderID = await ctx.setReminderAndStop(startMs, 'otter-copper-2290');

  const sealed = ctx.readSealedPayload(reminderID);

  await ctx.forgetThenCrash(startMs + 60_000, reminderID);

  const next = await ctx.startHostAt(startMs + 3_600_000);

  const bytesWhileRunning = ctx.readStoreBytes();

  await next.stop();

  expect(bytesWhileRunning).not.toContain(sealed);
});

test('it refuses a second start while another process holds the store', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const holder = await ctx.holdStoreInChild(startMs);
  const started = await ctx.start(startMs);

  expect(holder.firstLine).toContain('ready');
  expect(started).toMatchObject({ kind: 'failed', step: 'build' });
});

test('it starts on a store whose holding process was killed', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const holder = await ctx.holdStoreInChild(startMs);

  holder.child.kill('SIGKILL');

  await holder.child.exited;

  const started = await ctx.start(startMs);

  onTestFinished(async () => {
    invariant(started.kind === 'running', 'the host did not start');

    await started.stop();
  });

  expect(started).toMatchObject({ kind: 'running' });
});

test('it reports cleanup pending and keeps the forgotten bytes while a reader blocks the scrub', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const reminderID = await ctx.setReminderAndStop(startMs, 'lichen-anchor-5308');

  const sealed = ctx.readSealedPayload(reminderID);

  const started = await ctx.startRunningHostAt(startMs + 60_000);

  ctx.openReader();

  await started.client.call('reminders.forget', { reminderID });

  expect(started.host.cleanup()).toStrictEqual({
    kind: 'pending',
    sinceMs: expect.any(Number),
    attempts: expect.any(Number),
    lastError: expect.any(String),
  });

  expect(ctx.readStoreBytes()).toContain(sealed);
});

test('it clears the forgotten bytes on its own once the blocking reader ends, while nixie keeps running', async () => {
  const ctx = setupTest();
  const startMs = Date.UTC(2031, 6, 12, 8);

  const reminderID = await ctx.setReminderAndStop(startMs, 'lichen-anchor-5308');

  const sealed = ctx.readSealedPayload(reminderID);

  const started = await ctx.startRunningHostAt(startMs + 60_000);

  const reader = ctx.openReader();

  await started.client.call('reminders.forget', { reminderID });

  reader.release();

  const cleanup = await ctx.waitForCleanup(started.host);

  expect(cleanup).toStrictEqual({ kind: 'clean' });
  expect(ctx.readStoreBytes()).not.toContain(sealed);
});
