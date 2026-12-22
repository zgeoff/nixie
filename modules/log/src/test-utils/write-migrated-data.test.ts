import { expect, onTestFinished, test } from 'bun:test';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestTemplateOptions } from '@heynixie/testing';
import { readTestTemplate } from '@heynixie/testing';
import { getDataFilePath } from '../data/get-data-file-path';
import type { StartWriterOptions } from '../writer/start-writer';
import { startWriter } from '../writer/start-writer';
import { createMigratedTemplate, writeMigratedData } from './write-migrated-data';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'migrated-data-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const templates = new Set<string>();

  const runID = crypto.randomUUID();

  // the kit keeps every template in one folder, so each test names its own and removes it after
  onTestFinished(() =>
    Promise.all(
      [...templates].flatMap((template) => [
        rm(template, { recursive: true, force: true }),
        rm(`${template}.used`, { force: true }),
      ]),
    ),
  );

  const io = {
    createTemplate: async (options: TestTemplateOptions) => {
      const template = await readTestTemplate({ ...options, name: `${options.name}-${runID}` });

      templates.add(template);

      return template;
    },
    startWriter,
    copyDirectory: (from: string, to: string) => cp(from, to, { recursive: true }),
  };

  const readFixtureTemplate = () =>
    createMigratedTemplate({
      startWriter,
      createTemplate: (options) =>
        io.createTemplate({
          ...options,
          root: directory,
          write: (building) => writeFile(join(building, 'fixture'), 'ready'),
        }),
    });

  return {
    dataDir: join(directory, 'data'),
    otherDir: join(directory, 'other'),
    io,
    directory,
    readFixtureTemplate,
  };
}

test.each(['libs/db/src/migrations/0001-garden.test.ts', 'modules/log/src/writer/open.test.ts'])(
  'it reuses the migrated template after editing %s',
  async (file) => {
    const ctx = await setupTest();

    const path = join(ctx.directory, file);

    await Bun.write(path, 'first');

    const first = await ctx.readFixtureTemplate();

    await Bun.write(path, 'other');

    const second = await ctx.readFixtureTemplate();

    expect(second).toBe(first);
  },
);

test.each(['libs/db/src/migrations/0001-garden.ts', 'modules/log/src/writer/open.ts'])(
  'it rebuilds the migrated template after editing %s',
  async (file) => {
    const ctx = await setupTest();

    const path = join(ctx.directory, file);

    await Bun.write(path, 'first');

    const first = await ctx.readFixtureTemplate();

    await Bun.write(path, 'other');

    const second = await ctx.readFixtureTemplate();

    expect(second).not.toBe(first);
  },
);

test('it writes a data directory that a writer opens with no migration left to run', async () => {
  const ctx = await setupTest();

  await writeMigratedData(ctx.dataDir, ctx.io);

  const writer = await startWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  expect(writer.migration.from).toBeGreaterThan(0);
  expect(writer.migration.from).toBe(writer.migration.to);
});

test('it writes a data directory whose first writer starts at the first epoch', async () => {
  const ctx = await setupTest();

  await writeMigratedData(ctx.dataDir, ctx.io);

  const writer = await startWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  expect(writer.epoch).toBe(1);
});

test('it gives each data directory files of its own that a change to the other leaves alone', async () => {
  const ctx = await setupTest();

  await writeMigratedData(ctx.dataDir, ctx.io);
  await writeMigratedData(ctx.otherDir, ctx.io);

  const otherDatabase = getDataFilePath(ctx.otherDir, 'nixie.db');
  const otherKeys = getDataFilePath(ctx.otherDir, 'keys.db');

  const before = await Promise.all([readFile(otherDatabase), readFile(otherKeys)]);

  await writeFile(getDataFilePath(ctx.dataDir, 'nixie.db'), 'a changed database');
  await writeFile(getDataFilePath(ctx.dataDir, 'keys.db'), 'a changed key store');

  const files = await readdir(ctx.otherDir);
  const after = await Promise.all([readFile(otherDatabase), readFile(otherKeys)]);

  expect(files).toIncludeSameMembers(['nixie.db', 'keys.db']);
  expect(after).toStrictEqual(before);
});

test('it fails when the writer cannot open the folder it migrates', async () => {
  const ctx = await setupTest();

  await expect(
    writeMigratedData(ctx.dataDir, {
      ...ctx.io,
      startWriter: (options) => startWriter({ ...options, dataDir: join(options.dataDir, 'gone') }),
    }),
  ).rejects.toMatchObject({ code: 'ENOENT' });
});

test('it writes a data directory with no migration run by the start when the template exists', async () => {
  const ctx = await setupTest();

  await createMigratedTemplate(ctx.io);

  await writeMigratedData(ctx.dataDir, {
    ...ctx.io,
    startWriter: () => Promise.reject(new Error('a start ran a migration')),
  });

  const writer = await startWriter({ dataDir: ctx.dataDir });

  onTestFinished(() => writer.stop());

  expect(writer.migration.from).toBe(writer.migration.to);
});

test('it looks the template up once across the writes that share an io', async () => {
  const ctx = await setupTest();

  const lookedUp: string[] = [];

  const io = {
    ...ctx.io,
    createTemplate: (options: TestTemplateOptions) => {
      lookedUp.push(options.name);

      return ctx.io.createTemplate(options);
    },
  };

  await writeMigratedData(ctx.dataDir, io);
  await writeMigratedData(ctx.otherDir, io);

  expect(lookedUp).toStrictEqual(['nixie-migrated-data']);
});

test('it looks the template up again after a lookup that failed', async () => {
  const ctx = await setupTest();

  const writerDirs = [join(ctx.dataDir, 'gone')];

  const io = {
    ...ctx.io,
    startWriter: (options: StartWriterOptions) =>
      startWriter({ ...options, dataDir: writerDirs.shift() ?? options.dataDir }),
  };

  const failed = await Promise.allSettled([writeMigratedData(ctx.dataDir, io)]);
  const retried = await Promise.allSettled([writeMigratedData(ctx.otherDir, io)]);

  expect([...failed, ...retried]).toStrictEqual([
    { status: 'rejected', reason: expect.objectContaining({ code: 'ENOENT' }) },
    { status: 'fulfilled', value: undefined },
  ]);

  const writer = await startWriter({ dataDir: ctx.otherDir });

  onTestFinished(() => writer.stop());

  expect(writer.migration.from).toBe(writer.migration.to);
});

test('it looks the template up again after a copy from a removed template failed', async () => {
  const ctx = await setupTest();

  const io = { ...ctx.io };

  await writeMigratedData(ctx.dataDir, io);

  const template = await createMigratedTemplate(io);

  await rm(template, { recursive: true });

  const failed = await Promise.allSettled([writeMigratedData(join(ctx.otherDir, 'stale'), io)]);
  const retried = await Promise.allSettled([writeMigratedData(ctx.otherDir, io)]);

  expect([...failed, ...retried]).toStrictEqual([
    { status: 'rejected', reason: expect.objectContaining({ code: 'ENOENT' }) },
    { status: 'fulfilled', value: undefined },
  ]);

  const writer = await startWriter({ dataDir: ctx.otherDir });

  onTestFinished(() => writer.stop());

  expect(writer.migration.from).toBe(writer.migration.to);
});
