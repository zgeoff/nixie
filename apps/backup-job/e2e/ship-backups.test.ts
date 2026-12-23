import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseReceipt } from '@heynixie/backup-set';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import { openResticRepository } from '../src/restic/open-restic-repository.ts';
import { startRestic } from '../src/start-restic.ts';
import { seedPublishedSet } from '../src/test-utils/seed-published-set.ts';
import { writeStagedSet } from '../src/test-utils/write-staged-set.ts';

// CI installs the restic that it names, so there a missing one fails the test.
const isResticMissing =
  process.env['NIXIE_RESTIC_BINARY'] === undefined && process.env['CI'] === undefined;

async function setupTest() {
  const folder = createTempDir('ship-backups').path;

  const program = await resolveProgram('backup-job');

  const restic = process.env['NIXIE_RESTIC_BINARY'] ?? 'restic';
  const backupDir = join(folder, 'backup');
  const filesDir = join(folder, 'files');

  mkdirSync(backupDir);
  mkdirSync(filesDir);

  const runJob = (args: readonly string[], env: Readonly<Record<string, string>> = {}) =>
    run(program.command, {
      args,
      cwd: program.cwd,
      env: {
        NIXIE_RESTIC_BINARY: undefined,
        NIXIE_BACKUP_DIR: backupDir,
        NIXIE_FILES_DIR: filesDir,
        NIXIE_BACKUP_RESTIC: restic,
        NIXIE_BACKUP_DATA_REPOSITORY: join(folder, 'data-repository'),
        NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
        NIXIE_BACKUP_KEY_REPOSITORY: join(folder, 'key-repository'),
        NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
        ...env,
      },
    });

  const openRepository = (label: 'data' | 'keys', address: string, password: string) =>
    openResticRepository({
      label,
      settings: { address: join(folder, address), password },
      resticPath: Bun.which(restic) ?? restic,
      storageEnv: {},
      access: 'writes',
      startRestic,
    });

  const readKeys = async (args: readonly string[]) => {
    const ended = await run([restic, '--no-cache', '--no-lock'], {
      args,
      env: { RESTIC_REPOSITORY: join(folder, 'key-repository'), RESTIC_PASSWORD: 'key-word' },
    });

    return ended.stdout;
  };

  return {
    folder,
    runJob,
    repositories: {
      data: openRepository('data', 'data-repository', 'data-word'),
      keys: openRepository('keys', 'key-repository', 'key-word'),
    },

    // A restic that puts the floor over set 1 as the data is written, then removes the keys with this
    // line of shell, and never removes the data.
    writeCutShortRestic: (removeKeys: string) => {
      const path = join(folder, 'cut-short-restic');
      const floor = join(backupDir, 'floor.json');
      const keySnapshots = join(folder, 'key-repository', 'snapshots');

      writeFileSync(
        path,
        [
          '#!/bin/sh',
          `restic='${Bun.which(restic) ?? restic}'`,
          'case "$RESTIC_REPOSITORY $*" in',
          `  *data-repository*" backup "*) echo '{"format":1,"set":1}' > '${floor}' ;;`,

          // Waits until the keys are gone, as in the fault.
          `  *data-repository*" forget "*) while kill -0 $PPID && ls '${keySnapshots}' | grep -q .; do sleep 0.1; done; exit 1 ;;`,
          `  *key-repository*" forget "*) ${removeKeys} ;;`,
          'esac',
          'exec "$restic" "$@"',
        ].join('\n'),
      );

      chmodSync(path, 0o755);

      return path;
    },
    readData: async () => {
      const ended = await run([restic, '--no-cache', '--no-lock'], {
        args: ['snapshots', '--json'],
        env: { RESTIC_REPOSITORY: join(folder, 'data-repository'), RESTIC_PASSWORD: 'data-word' },
      });

      const listed: unknown = JSON.parse(ended.stdout);

      return listed;
    },
    stage: (set: number, logSeq: number) => writeStagedSet(backupDir, { set, logSeq }),
    writeFile: (name: string, text: string) => {
      writeFileSync(join(filesDir, name), text);
    },
    readReceipt: (set: string) =>
      parseReceipt(readFileSync(join(backupDir, set, 'receipt.json'), 'utf8')),

    // Every piece of a file that the key repository holds, in clear text.
    readKeyBlobs: async () => {
      const listed = await readKeys(['list', 'blobs']);

      const blobIDs = listed
        .split('\n')
        .filter((line) => line.startsWith('data '))
        .map((line) => line.split(' ').at(-1) ?? '');

      return Promise.all(blobIDs.map((blobID) => readKeys(['cat', 'blob', blobID])));
    },
  };
}

test.skipIf(isResticMissing)(
  'it keeps the newest key snapshot alone and prunes the blob of every older one, while the data repo keeps both',
  async () => {
    const ctx = await setupTest();

    await seedPublishedSet(ctx.repositories, {
      publish: 1,
      logSeq: 100,
      folder: join(ctx.folder, 'earlier'),
    });

    ctx.stage(2, 200);

    const job = await ctx.runJob(['run']);
    const [blobs, data] = await Promise.all([ctx.readKeyBlobs(), ctx.readData()]);

    expect({
      exitCode: job.exitCode,
      receipt: ctx.readReceipt('000000000002'),
      blobs,
      data,
    }).toStrictEqual({
      exitCode: 0,
      receipt: { format: 1, set: 2, outcome: 'published', publish: 2 },
      blobs: ['keys at 200'],
      data: [
        expect.objectContaining({ tags: expect.toIncludeAllMembers(['publish-1']) }),
        expect.objectContaining({ tags: expect.toIncludeAllMembers(['publish-2']) }),
      ],
    });
  },
);

test.skipIf(isResticMissing).each([
  ['storage refused the removal of its data', 1, 'exec "$restic" "$@"'],
  [
    'the job was killed before it pruned the keys and removed the data',
    137,
    '"$restic" --no-cache forget "$3"; kill -9 $PPID',
  ],
])(
  'it publishes the next set after a forget withdrew the first one and %s',
  async (_when, cutShortExitCode, removeKeys) => {
    const ctx = await setupTest();

    ctx.stage(1, 100);

    const cutShort = await ctx.runJob(['run'], {
      NIXIE_BACKUP_RESTIC: ctx.writeCutShortRestic(removeKeys),
    });

    const orphans = await ctx.readData();

    ctx.stage(2, 200);

    const job = await ctx.runJob(['run']);
    const [keys, data] = await Promise.all([ctx.readKeyBlobs(), ctx.readData()]);

    expect({
      cutShortExitCode: cutShort.exitCode,
      orphans,
      exitCode: job.exitCode,
      receipt: ctx.readReceipt('000000000002'),
      data,
      keys,
    }).toStrictEqual({
      cutShortExitCode,
      orphans: [
        expect.objectContaining({ tags: expect.toIncludeAllMembers(['seq-100', 'unfinished']) }),
      ],
      exitCode: 0,
      receipt: { format: 1, set: 2, outcome: 'published', publish: 2 },
      data: [
        expect.objectContaining({
          tags: ['publish-2', 'seq-200', 'copy-copy-2', 'line-0-0-first'],
        }),
      ],
      keys: ['keys at 200'],
    });
  },
);

test.skipIf(isResticMissing)(
  'it fetches a pair back with the files, and leaves out a file that was half written',
  async () => {
    const ctx = await setupTest();

    const to = join(ctx.folder, 'fetched');

    ctx.writeFile('kettle', 'sealed kettle');
    ctx.writeFile('spade.partial', 'sealed spa');
    ctx.stage(1, 100);

    await ctx.runJob(['run']);

    const fetched = await ctx.runJob(['fetch', '--to', to]);

    expect({
      exitCode: fetched.exitCode,
      names: readdirSync(to).toSorted(),
      data: readFileSync(join(to, 'nixie.db'), 'utf8'),
      keys: readFileSync(join(to, 'keys.db'), 'utf8'),
      files: readdirSync(join(to, 'files')),
      kettle: readFileSync(join(to, 'files', 'kettle'), 'utf8'),
    }).toStrictEqual({
      exitCode: 0,
      names: ['files', 'keys.db', 'nixie.db'],
      data: 'data at 100',
      keys: 'keys at 100',
      files: ['kettle'],
      kettle: 'sealed kettle',
    });
  },
);

test.skipIf(isResticMissing)(
  'it refuses a repository whose password is wrong, rather than making another',
  async () => {
    const ctx = await setupTest();

    ctx.stage(1, 100);

    await ctx.runJob(['run']);

    ctx.stage(2, 200);

    const job = await ctx.runJob(['run'], { NIXIE_BACKUP_KEY_PASSWORD: 'other-word' });
    const blobs = await ctx.readKeyBlobs();

    expect({
      exitCode: job.exitCode,
      receipt: ctx.readReceipt('000000000002'),
      blobs,
    }).toStrictEqual({
      exitCode: 1,
      receipt: {
        format: 1,
        set: 2,
        outcome: 'failed',
        failure: expect.stringContaining('wrong password'),
      },
      blobs: ['keys at 100'],
    });
  },
);
