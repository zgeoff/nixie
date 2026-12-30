import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTestProgram } from './test-utils/create-test-program.ts';

function setupTest() {
  return createTestProgram();
}

test('it keeps the store, the model and the moved clock for the next start of the program', async () => {
  const ctx = await setupTest();
  const first = await ctx.createRunner();

  await first.reset('scripted');

  await writeFile(ctx.dataPath, 'a conversation');

  await first.start();

  first.advanceClock(60_000);

  await first.stop();

  const next = await ctx.createRunner();

  await next.start();

  expect({
    model: next.readModel(),
    store: await Bun.file(ctx.dataPath).text(),
    skipped: ctx.lines.filter((line) => line.startsWith('skipped')),
  }).toStrictEqual({
    model: 'scripted',
    store: 'a conversation',
    skipped: ['skipped 0', 'skipped 60000'],
  });
});

test('it tells nixie the address that stands in for an origin', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();

  expect(ctx.lines).toContain('stand-ins {"https://api.orchard.test":"http://127.0.0.1:9"}');
});

test('it moves the clock while nixie is off, for its next start', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();
  await runner.stop();

  runner.advanceClockWhileOff(60_000);

  await runner.start();

  const kept: unknown = await Bun.file(join(ctx.dataPath, '..', 'kept.json')).json();

  expect({
    kept,
    skipped: ctx.lines.filter((line) => line.startsWith('skipped')),
  }).toStrictEqual({
    kept: { model: 'real', skippedMs: 60_000 },
    skipped: ['skipped 0', 'skipped 60000'],
  });
});

test('it installs an empty store on the real time at a reset, and keeps nothing of the last one', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();

  runner.advanceClock(60_000);

  await runner.updateSandboxHost('off');
  await runner.updateDisk('full');

  await writeFile(ctx.dataPath, 'a conversation');

  await Bun.write(join(ctx.dataPath, '..', 'files', 'orchard.txt'), 'pears');
  await runner.stop();
  await runner.reset('scripted');

  const names = await readdir(join(ctx.dataPath, '..'));

  expect({
    names: names.toSorted(),
    store: await Bun.file(ctx.dataPath).text(),
    skippedMs: runner.readSkippedMs(),
  }).toStrictEqual({
    names: ['kept.json', 'nixie.db', 'root.key'],
    store: 'empty',
    skippedMs: 0,
  });
});

test('it installs again when the last install never ended', async () => {
  const ctx = await setupTest();
  const first = await ctx.createRunner();

  await Bun.file(join(ctx.dataPath, '..', 'kept.json')).delete();

  await writeFile(ctx.dataPath, 'half a store');

  await first.stop();
  await ctx.createRunner();

  const store = await Bun.file(ctx.dataPath).text();

  expect(store).toBe('empty');
});

test('it keeps the store when nixie refuses the backup, and says why', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  const restoring = runner.restore('/fetched', { setsStoreAside: false });

  await expect(restoring).rejects.toThrow('refused store-unreadable: move the store aside first');

  const store = await Bun.file(ctx.dataPath).text();

  expect(store).toBe('empty');
});

test('it puts a backup in place of the store', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.restore('/fetched', { setsStoreAside: true });

  const store = await Bun.file(ctx.dataPath).text();

  expect(store).toBe('a backup');
});

test('it restores only the files of the backup when it sets the store aside', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await Bun.write(join(ctx.filesPath, 'pears.txt'), 'a file the backup lacks');
  await Bun.write(join(ctx.filesPath, 'plums.txt'), 'the live plums');
  await Bun.write(join(ctx.requestCopiesPath, 'request'), 'a copy that no backup holds');
  await Bun.write(join(ctx.backupPath, 'files', 'plums.txt'), 'the plums of the backup');
  await runner.restore(ctx.backupPath, { setsStoreAside: true });

  const names = await readdir(ctx.filesPath);
  const plums = await Bun.file(join(ctx.filesPath, 'plums.txt')).text();

  expect({ names, plums, hasCopies: existsSync(ctx.requestCopiesPath) }).toStrictEqual({
    names: ['plums.txt'],
    plums: 'the plums of the backup',
    hasCopies: false,
  });
});

test('it leaves the files in place when it restores over the store', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  // the stand-in takes a restore only where no store is
  await Bun.file(ctx.dataPath).delete();
  await Bun.write(join(ctx.filesPath, 'pears.txt'), 'pears');
  await Bun.write(join(ctx.backupPath, 'files', 'plums.txt'), 'plums');
  await runner.restore(ctx.backupPath, { setsStoreAside: false });

  const names = await readdir(ctx.filesPath);

  expect(names.toSorted()).toStrictEqual(['pears.txt', 'plums.txt']);
});

test('it installs an empty store and says so when a restore onto a fresh installation fails', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await Bun.write(join(ctx.filesPath, 'pears.txt'), 'pears');
  await Bun.write(join(ctx.backupPath, 'files', 'plums.txt'), 'plums');
  await Bun.write(join(ctx.backupPath, 'full-disk'), '');

  const restoring = runner.restore(ctx.backupPath, { setsStoreAside: true });

  await expect(restoring).rejects.toThrow(
    /nixie has a new, empty store: .*refused restore-failed: the disk is full/u,
  );

  const names = await readdir(join(ctx.dataPath, '..'));
  const store = await Bun.file(ctx.dataPath).text();

  expect({ store, names: names.toSorted() }).toStrictEqual({
    store: 'empty',
    names: ['kept.json', 'nixie.db', 'root.key'],
  });
});

test('it moves no clock, and keeps no move, after a signal ended nixie', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();
  await runner.stop();

  expect(() => {
    runner.advanceClock(60_000);
  }).toThrow();

  const kept: unknown = await Bun.file(join(ctx.dataPath, '..', 'kept.json')).json();

  expect(kept).toStrictEqual({ model: 'real', skippedMs: 0 });
});
