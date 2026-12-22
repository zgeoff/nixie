import { expect, onTestFinished, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  formatBackupFile,
  parseBackupFile,
  restoreCheckLayout,
  restoreCheckOutcomeSchema,
} from '@heynixie/wire/backup';
import { localFetchFiles } from '../fetch/local-fetch-files';
import { localJobFiles } from '../local-job-files';
import { buildResticClient } from '../restic/build-restic-client';
import { startRestic } from '../start-restic';
import { createStubRestic } from '../test-utils/create-stub-restic';
import { runRestoreCheckFetch } from './run-restore-check-fetch';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-restore-check-fetch-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const restic = await createStubRestic(directory);

  const dataRepository = { repository: join(directory, 'repos', 'data'), password: 'data-pass' };
  const keyRepository = { repository: join(directory, 'repos', 'keys'), password: 'key-pass' };

  const repos = {
    data: buildResticClient({ restic, backendEnv: {}, startRestic }, dataRepository, 'data'),
    keys: buildResticClient({ restic, backendEnv: {}, startRestic }, keyRepository, 'key'),
  };

  await repos.data.createRepository();
  await repos.keys.createRepository();

  const stagingDir = join(directory, 'backup');
  const checkDir = join(stagingDir, restoreCheckLayout.directory);
  const fetchDir = join(stagingDir, restoreCheckLayout.fetchDirectory);

  const writePublish = async (publish: number) => {
    const keyFile = join(directory, `keys-${String(publish)}.bin`);
    const dataFile = join(directory, `data-${String(publish)}.bin`);

    await writeFile(keyFile, new Uint8Array([0x00, 0xff, publish]));
    await writeFile(dataFile, new Uint8Array([0xfe, 0x01, publish]));

    const tags = [`set-${String(publish)}`, 'kind-scheduled', `publish-${String(publish)}`];

    await repos.keys.writeSnapshot(keyFile, 'keys.db', tags);
    await repos.data.writeSnapshot(dataFile, 'nixie.db', tags);
  };

  const writeRequest = async () => {
    await mkdir(checkDir, { recursive: true });

    await writeFile(
      join(checkDir, restoreCheckLayout.request),
      formatBackupFile({ format: 1, requestedAt: 1_798_761_600_000 }),
    );
  };

  const request = {
    stagingDir,
    repos,
    files: localJobFiles,
    fetchFiles: localFetchFiles,
    now: () => 1_798_761_660_000,
  };

  return { checkDir, fetchDir, writePublish, writeRequest, request };
}

test('it fetches the newest pair into the copies folder and writes a fetched outcome', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writePublish(2);
  await ctx.writeRequest();

  const outcome = await runRestoreCheckFetch(ctx.request);
  const copies = await readdir(join(ctx.fetchDir, restoreCheckLayout.copies));
  const keys = await Bun.file(join(ctx.fetchDir, 'copies', 'keys.db')).bytes();

  const text = await Bun.file(
    join(ctx.fetchDir, restoreCheckLayout.outcome(1_798_761_600_000)),
  ).text();

  expect(outcome).toStrictEqual({
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    status: 'fetched',
    step: null,
  });

  expect(copies.toSorted()).toStrictEqual(['fetched-pair.json', 'keys.db', 'nixie.db']);
  expect(keys).toStrictEqual(new Uint8Array([0x00, 0xff, 2]));

  expect(parseBackupFile(text, restoreCheckOutcomeSchema)).toStrictEqual({
    value: {
      format: 1,
      requestedAt: 1_798_761_600_000,
      writtenAt: 1_798_761_660_000,
      status: 'fetched',
      step: null,
    },
  });
});

test('it writes a failed outcome that names the step when the repositories hold no snapshot', async () => {
  const ctx = await setupTest();

  await ctx.writeRequest();

  const outcome = await runRestoreCheckFetch(ctx.request);

  expect(outcome).toStrictEqual({
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    status: 'failed',
    step: 'pick',
  });
});

test('it fetches again over the leftovers of a crashed fetch', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  await mkdir(join(ctx.fetchDir, restoreCheckLayout.copies), { recursive: true });
  await writeFile(join(ctx.fetchDir, restoreCheckLayout.copies, 'keys.db'), 'half a copy');

  const outcome = await runRestoreCheckFetch(ctx.request);

  expect(outcome?.status).toBe('fetched');
});

test('it fetches nothing when nixie asked for no check', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);

  const outcome = await runRestoreCheckFetch(ctx.request);

  const exists = existsSync(ctx.fetchDir);

  expect(outcome).toBeNull();
  expect(exists).toBeFalse();
});

test('it answers a request once', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  await runRestoreCheckFetch(ctx.request);

  const second = await runRestoreCheckFetch(ctx.request);

  expect(second).toBeNull();
});

test('it answers again a request that follows an answered one', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  await runRestoreCheckFetch(ctx.request);

  await writeFile(
    join(ctx.checkDir, restoreCheckLayout.request),
    formatBackupFile({ format: 1, requestedAt: 1_798_761_700_000 }),
  );

  const second = await runRestoreCheckFetch(ctx.request);

  expect(second?.requestedAt).toBe(1_798_761_700_000);
});

test('it writes no outcome and leaves no folder of nixie when nixie withdraws the request before the fetch starts', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  const fetchFiles = {
    ...localFetchFiles,
    createDirectory: async (path: string) => {
      await rm(ctx.checkDir, { recursive: true, force: true });

      await localFetchFiles.createDirectory(path);
    },
  };

  const outcome = await runRestoreCheckFetch({ ...ctx.request, fetchFiles });

  expect(outcome).toBeNull();
  expect(existsSync(ctx.checkDir)).toBeFalse();
  expect(existsSync(ctx.fetchDir)).toBeFalse();
});

test('it writes no outcome when nixie replaces the request during the fetch', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  const fetchFiles = {
    ...localFetchFiles,
    createDirectory: async (path: string) => {
      await localFetchFiles.createDirectory(path);

      await writeFile(
        join(ctx.checkDir, restoreCheckLayout.request),
        formatBackupFile({ format: 1, requestedAt: 1_798_761_700_000 }),
      );
    },
  };

  const outcome = await runRestoreCheckFetch({ ...ctx.request, fetchFiles });

  expect(outcome).toBeNull();
  expect(existsSync(ctx.fetchDir)).toBeFalse();
});

test('it never writes into the folder of a request that replaced the one it answers', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  // the replacement lands after the job's last check of the request
  const files = {
    ...localJobFiles,
    writeFile: async (path: string, text: string) => {
      await localJobFiles.writeFile(path, text);

      await writeFile(
        join(ctx.checkDir, restoreCheckLayout.request),
        formatBackupFile({ format: 1, requestedAt: 1_798_761_700_000 }),
      );
    },
  };

  await runRestoreCheckFetch({ ...ctx.request, files });

  const names = await readdir(ctx.checkDir);

  expect(names).toStrictEqual([restoreCheckLayout.request]);
});

test('it leaves the outcome of a replaced request where nixie never reads it', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  // the replacement lands after the job's last check of the request, as the outcome is written
  const files = {
    ...localJobFiles,
    writeFile: async (path: string, text: string) => {
      await writeFile(
        join(ctx.checkDir, restoreCheckLayout.request),
        formatBackupFile({ format: 1, requestedAt: 1_798_761_700_000 }),
      );

      await localJobFiles.writeFile(path, text);
    },
  };

  await runRestoreCheckFetch({ ...ctx.request, files });

  const names = await readdir(ctx.fetchDir);

  expect(names.toSorted()).toStrictEqual([
    restoreCheckLayout.copies,
    restoreCheckLayout.outcome(1_798_761_600_000),
  ]);
});

test('it answers when nixie removes the folder right after it reads the outcome', async () => {
  const ctx = await setupTest();

  await ctx.writePublish(1);
  await ctx.writeRequest();

  const files = {
    ...localJobFiles,
    renameFile: async (from: string, to: string) => {
      await localJobFiles.renameFile(from, to);

      await rm(ctx.fetchDir, { recursive: true, force: true });
    },
  };

  const outcome = await runRestoreCheckFetch({ ...ctx.request, files });

  expect(outcome).toStrictEqual({
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    status: 'fetched',
    step: null,
  });
});
