import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  FETCH_FILES,
  SET_FILES,
  SHARED_FILES,
  parseFetchAnswer,
  parseReceipt,
} from '@heynixie/backup-set';
import { writeQuickRepository } from '@heynixie/backup-set/test-utils';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import { z } from 'zod';
import { openResticRepository } from '../src/restic/open-restic-repository.ts';
import { startRestic } from '../src/start-restic.ts';
import { buildMockSnapshotMark } from '../src/test-utils/build-mock-snapshot-mark.ts';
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

  const packsDir = join(folder, 'key-repository', 'data');

  const updatePackFolders = (mode: number) => {
    for (const name of readdirSync(packsDir)) {
      chmodSync(join(packsDir, name), mode);
    }
  };

  return {
    folder,
    runJob,

    // Without them, the job makes its own, which each restic command takes half a second to open.
    writeQuickRepositories: () => {
      writeQuickRepository(join(folder, 'data-repository'), 'data-word');
      writeQuickRepository(join(folder, 'key-repository'), 'key-word');
    },

    // Restic with a storage that deletes no pack of the keys from the first removal on.
    writeRefusingRestic: () => {
      const path = join(folder, 'refusing-restic');

      const lines = [
        '#!/bin/sh',
        'case "$RESTIC_REPOSITORY $*" in',
        `  *key-repository*" forget "*) chmod a-w '${packsDir}'/* ;;`,
        'esac',
        `exec '${Bun.which(restic) ?? restic}' "$@"`,
      ];

      writeFileSync(path, lines.join('\n'));
      chmodSync(path, 0o755);

      return path;
    },
    refuseDeletes: () => {
      updatePackFolders(0o555);
    },
    allowDeletes: () => {
      updatePackFolders(0o755);
    },

    // How many packs of keys storage holds. The one snapshot of a set takes two: its file, and its list
    // of files.
    countKeyPacks: () =>
      readdirSync(packsDir, { recursive: true, withFileTypes: true }).filter((entry) =>
        entry.isFile(),
      ).length,
    repositories: {
      data: openRepository('data', 'data-repository', 'data-word'),
      keys: openRepository('keys', 'key-repository', 'key-word'),
    },

    // Drops a key snapshot as restic does before it prunes, where a kill leaves the bytes behind.
    removeKeySnapshotAlone: async (snapshotID: string) => {
      await run([restic, '--no-cache'], {
        args: ['forget', snapshotID],
        env: { RESTIC_REPOSITORY: join(folder, 'key-repository'), RESTIC_PASSWORD: 'key-word' },
      });
    },
    readData: async () => {
      const ended = await run([restic, '--no-cache', '--no-lock'], {
        args: ['snapshots', '--json'],
        env: { RESTIC_REPOSITORY: join(folder, 'data-repository'), RESTIC_PASSWORD: 'data-word' },
      });

      const listed: unknown = JSON.parse(ended.stdout);

      return listed;
    },
    askForCheck: () => {
      const request = join(backupDir, SHARED_FILES.fetchRequest);

      mkdirSync(request);

      writeFileSync(
        join(request, FETCH_FILES.request),
        JSON.stringify({ format: 1, askedAtMs: 5000 }),
      );
    },
    readCheck: () => {
      const fetched = join(backupDir, SHARED_FILES.fetched);

      return {
        answer: parseFetchAnswer(readFileSync(join(fetched, FETCH_FILES.answer), 'utf8')),
        names: readdirSync(join(fetched, FETCH_FILES.pair)).toSorted(),
      };
    },
    stageWithFiles: (set: number, logSeq: number, stagedFiles: readonly string[] = []) => {
      const staged = writeStagedSet(backupDir, { set, logSeq, stagedFiles });
      const files = join(staged, SET_FILES.files);

      mkdirSync(files);

      return files;
    },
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
  'it keeps the keys of both the legacy backup and the new pair',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    await seedPublishedSet(ctx.repositories, {
      publish: 1,
      logSeq: 100,
      folder: join(ctx.folder, 'earlier'),
    });

    ctx.stageWithFiles(2, 200);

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
      blobs: expect.toIncludeSameMembers(['keys at 100', 'keys at 200']),
      data: [
        expect.objectContaining({ tags: expect.toIncludeAllMembers(['publish-1']) }),
        expect.objectContaining({ tags: expect.toIncludeAllMembers(['paired-publish-2']) }),
      ],
    });
  },
);

test.skipIf(isResticMissing)(
  'it publishes the next set, and leaves no key of the first, after a legacy job was killed withdrawing it',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    const data = ctx.repositories.data;
    const keys = ctx.repositories.keys;
    const first = writeStagedSet(join(ctx.folder, 'earlier'), { set: 1, logSeq: 100 });
    const mark = buildMockSnapshotMark();

    await Promise.all([
      data.writePaths([join(first, 'nixie.db')], mark),
      keys
        .writeFile(join(first, 'keys.db'), 'keys.db', mark)
        .then((snapshotID) => ctx.removeKeySnapshotAlone(snapshotID)),
    ]);

    ctx.stageWithFiles(2, 200);

    const job = await ctx.runJob(['run']);
    const [blobs, listed] = await Promise.all([ctx.readKeyBlobs(), ctx.readData()]);

    expect({
      exitCode: job.exitCode,
      receipt: ctx.readReceipt('000000000002'),
      blobs,
      data: listed,
    }).toStrictEqual({
      exitCode: 0,
      receipt: { format: 1, set: 2, outcome: 'published', publish: 2 },
      blobs: ['keys at 200'],
      data: [
        expect.objectContaining({
          tags: [
            'paired-publish-2',
            'seq-200',
            'copy-copy-2',
            'set-2',
            'why-schedule',
            'line-0-0-first',
          ],
        }),
      ],
    });
  },
);

test.skipIf(isResticMissing)(
  'it fails the set while storage refuses to delete the bytes of the older keys',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    // The next publication removes this incomplete upload and its keys.
    const first = writeStagedSet(join(ctx.folder, 'earlier'), { set: 1, logSeq: 100 });
    const mark = buildMockSnapshotMark({ paired: true });

    await Promise.all([
      ctx.repositories.data.writePaths([join(first, 'nixie.db')], mark),
      ctx.repositories.keys.writeFile(join(first, 'keys.db'), 'keys.db', mark),
    ]);

    ctx.stageWithFiles(2, 200);

    const job = await ctx.runJob(['run'], { NIXIE_BACKUP_RESTIC: ctx.writeRefusingRestic() });

    ctx.allowDeletes();

    expect({
      exitCode: job.exitCode,
      receipt: ctx.readReceipt('000000000002'),
      keyPacks: ctx.countKeyPacks(),
    }).toStrictEqual({
      exitCode: 1,
      receipt: {
        format: 1,
        set: 2,
        outcome: 'failed',
        failure:
          'storage still holds keys that the job removed; let the job delete from the key repository',
      },
      keyPacks: 4,
    });
  },
);

test.skipIf(isResticMissing)(
  'it tells that storage kept the bytes of a removed key, until a later removal takes them too',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    const keys = ctx.repositories.keys;
    const earlier = join(ctx.folder, 'earlier');
    const older = join(writeStagedSet(earlier, { set: 1, logSeq: 100 }), 'keys.db');
    const newer = join(writeStagedSet(earlier, { set: 2, logSeq: 200 }), 'keys.db');

    const olderID = await keys.writeFile(older, 'keys.db', buildMockSnapshotMark());
    const newerID = await keys.writeFile(newer, 'keys.db', buildMockSnapshotMark({ publish: 2 }));

    ctx.refuseDeletes();

    await keys.removeSnapshots([olderID]);

    const refused = { hasLeftovers: await keys.readHasLeftovers(), packs: ctx.countKeyPacks() };

    ctx.allowDeletes();

    await keys.removeSnapshots([newerID]);

    const allowed = { hasLeftovers: await keys.readHasLeftovers(), packs: ctx.countKeyPacks() };

    expect({ refused, allowed }).toStrictEqual({
      refused: { hasLeftovers: true, packs: 4 },
      allowed: { hasLeftovers: false, packs: 0 },
    });
  },
);

test.skipIf(isResticMissing)(
  'it restores only the databases for a check and includes staged files in a full fetch',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    const to = join(ctx.folder, 'fetched');
    const files = ctx.stageWithFiles(1, 100, ['kettle']);

    writeFileSync(join(files, 'kettle'), 'sealed kettle');
    writeFileSync(join(files, 'spade.partial'), 'sealed spa');

    ctx.writeFile('kettle', 'later live contents');
    ctx.askForCheck();

    await ctx.runJob(['run']);

    expect(ctx.readCheck()).toStrictEqual({
      answer: { format: 1, askedAtMs: 5000, outcome: 'fetched', fileNames: ['kettle'] },
      names: ['keys.db', 'nixie.db'],
    });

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

    // Real ones, because no other test here has restic make a repository.
    await Promise.all([ctx.repositories.data.create(), ctx.repositories.keys.create()]);

    await seedPublishedSet(ctx.repositories, {
      publish: 1,
      logSeq: 100,
      folder: join(ctx.folder, 'earlier'),
    });

    ctx.stageWithFiles(2, 200);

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

test.skipIf(isResticMissing)(
  'it lists each snapshot of both repositories, and fetches an older one by its ID',
  async () => {
    const ctx = await setupTest();

    const snapshotLineSchema = z.looseObject({ snapshotID: z.string() });

    ctx.writeQuickRepositories();

    await seedPublishedSet(ctx.repositories, {
      publish: 1,
      logSeq: 100,
      folder: join(ctx.folder, 'earlier'),
    });

    ctx.stageWithFiles(2, 200);

    await ctx.runJob(['run']);

    const listed = await ctx.runJob(['snapshots']);

    const lines = listed.stdout
      .trim()
      .split('\n')
      .map((line) => snapshotLineSchema.parse(JSON.parse(line)));

    const to = join(ctx.folder, 'fetched');

    await ctx.runJob(['fetch', '--to', to, '--data-snapshot', lines[0]?.snapshotID ?? 'none']);

    const shipped = {
      snapshotID: expect.stringMatching(/^[0-9a-f]{64}$/u),
      time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u),
      why: 'schedule',
    };

    expect({
      lines,
      data: readFileSync(join(to, 'nixie.db'), 'utf8'),
      keys: readFileSync(join(to, 'keys.db'), 'utf8'),
    }).toStrictEqual({
      lines: [
        { ...shipped, repository: 'data', set: 1, publish: 1 },
        { ...shipped, repository: 'data', set: 2, publish: 2 },
        { ...shipped, repository: 'key', set: 1, publish: 1 },
        { ...shipped, repository: 'key', set: 2, publish: 2 },
      ],
      data: 'data at 100',
      keys: 'keys at 100',
    });
  },
);
