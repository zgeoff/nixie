import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { openBusyReader } from '../test-utils/open-busy-reader.ts';
import { openLockHolder } from '../test-utils/open-lock-holder.ts';
import { seedLostCopyKey } from '../test-utils/seed-lost-copy-key.ts';
import { startBarnHost } from '../test-utils/start-barn-host.ts';
import type { BarnPlan } from '../test-utils/start-barn-host.ts';
import { writeDamagedPage } from '../test-utils/write-damaged-page.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_STAGE_PREFIX, UPGRADE_COPY_COLUMN, UPGRADE_STAGE_MARK } from './constants.ts';
import { formatStageIdentity } from './format-stage-identity.ts';
import { readEveryByte } from './read-every-byte.ts';
import { readWayBack } from './read-way-back.ts';
import { RESTORE_STEPS, restoreBackup } from './restore-backup.ts';
import type { BackupRestoreRequest, RestoreSteps } from './types.ts';
import { writeBackup } from './write-backup.ts';

type Barn = Awaited<ReturnType<typeof startBarnHost>>;

// Where a restore stops: after the join beside the data path or the backup's files, then on either side
// of the restored store's move into place.
type StopPoint = 'joining' | 'joined' | 'added-files' | 'moving' | 'moved';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-restore-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // A barn host reads no root key, so a stand-in file gives a backup with files a key to leave out.
  writeFileSync(join(folder, 'root.key'), 'a root key');

  const dataPath = join(folder, 'nixie.db');
  const lines: string[] = [];
  const clock = { now: () => 5000, sleep: () => Promise.resolve() };

  const ids = {
    uuid: () => crypto.randomUUID(),
    bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  };

  const start = async (atMs: number, more: Partial<BarnPlan> = {}) => {
    const barn = await startBarnHost({
      path: dataPath,
      atMs,
      retry: { kind: 'never' },
      post: () => Promise.resolve('posted'),
      ...more,
    });

    onTestFinished(async () => {
      await barn.stop();
    });

    return barn;
  };

  // A start on a release whose notes projection can't read a kept note, which adds this many sheds.
  const startUnreadable = (atMs: number, sheds: number) =>
    start(atMs, {
      isUpgradeCopied: true,
      sheds,
      notes: { version: 2, isReadable: false },
    });

  // A start that copies the store, then fails the upgrade it copied for, so the mark stays.
  const startFailingUpgrade = (atMs: number) =>
    start(atMs, {
      isUpgradeCopied: true,
      sheds: 1,
      wrap: (store) => ({
        ...store,
        runMigrations: (owners, migratedAtMs) =>
          owners.some((owner) => owner.name === 'barn')
            ? Promise.reject(new Error('the disk is full'))
            : store.runMigrations(owners, migratedAtMs),
      }),
    });

  const backup = async (to: string, source = dataPath, filesDir: string | null = null) => {
    const opened = await openSqliteStore(source, { log: () => {} });

    invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

    try {
      return await writeBackup(opened.store, {
        folder: join(folder, to),
        dataPath: source,
        filesDir,
        rootKeyPath: join(folder, 'root.key'),
        clock,
        ids,
      });
    } finally {
      await opened.store.close();
    }
  };

  const buildRequest = (from: string, filesDir: string | null): BackupRestoreRequest => ({
    from: join(folder, from),
    dataPath,
    filesDir,
    rootKeyPath: join(folder, 'root.key'),
    isConfirmed: true,
    warn: (line) => {
      lines.push(line);
    },
    log: () => {},
    clock,
    ids,
  });

  // Restores, and keeps the refusal after the warnings, as the command prints them. Gives how it ended.
  const restore = async (request: BackupRestoreRequest, steps: RestoreSteps) => {
    const restored = await restoreBackup(request, steps);

    if (restored.kind === 'refused') {
      lines.push(`refused ${restored.reason}: ${restored.detail}`);

      return 'refused';
    }

    return restored.isHeld ? 'held' : 'put-back';
  };

  return {
    dataPath,
    lines,
    start,
    startUnreadable,
    startFailingUpgrade,
    backup,
    buildRequest,
    writeNote: async (barn: Barn, note: string) => {
      const noted = await barn.capability.act('barn.note', { note });

      invariant(noted.kind === 'done', `the note was not kept: ${noted.kind}`);

      return noted.value;
    },
    forget: (barn: Barn, note: string) =>
      barn.capability.act('kernel.forget', { subject: { type: 'barn.note', id: note } }),
    restore: (
      from: string,
      openLock: typeof openWriterLock = openWriterLock,
      filesDir: string | null = null,
      listKeptFiles?: BackupRestoreRequest['listKeptFiles'],
    ) =>
      restore(
        {
          ...buildRequest(from, filesDir),
          ...(listKeptFiles === undefined ? {} : { listKeptFiles }),
        },
        { ...RESTORE_STEPS, openLock },
      ),

    // Restores with some steps in place of the real ones.
    restoreWith: (from: string, steps: Partial<RestoreSteps>) =>
      restore(buildRequest(from, null), { ...RESTORE_STEPS, ...steps }),

    // Restores with a short wait for a store that another program locks.
    restoreImpatiently: (from: string) =>
      restore(buildRequest(from, null), {
        ...RESTORE_STEPS,
        openStore: (path, options) => openSqliteStore(path, { ...options, busyTimeoutMs: 20 }),
      }),

    // Restores in a process of its own that is killed right after the step, and gives the signal that
    // ended it.
    killRestore: async (step: string, from: string, filesDir: string) => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, '../test-utils/run-restore-child.ts'),
          JSON.stringify({
            from: join(folder, from),
            dataPath,
            filesDir,
            rootKeyPath: join(folder, 'root.key'),
            step,
          }),
        ],
        { stdout: 'inherit', stderr: 'inherit' },
      );

      await child.exited;

      return child.signalCode;
    },

    // Keeps two notes, backs up, then forgets the first on the store that runs on.
    writeBackupThenForget: async (
      more: { readonly before?: Partial<BarnPlan>; readonly after?: Partial<BarnPlan> } = {},
    ) => {
      const original = await start(1000, more.before);
      const gone = await original.capability.act('barn.note', { note: 'the gate code' });
      const kept = await original.capability.act('barn.note', { note: 'buy seed' });

      invariant(gone.kind === 'done' && kept.kind === 'done', 'both notes were kept');

      await original.stop();

      const backedUp = await backup('saved');
      const live = await start(2000, more.after);

      await live.capability.act('kernel.forget', {
        subject: { type: 'barn.note', id: gone.value },
      });

      await live.stop();

      return { gone: gone.value, kept: kept.value, backedUp };
    },
    readIsErased: async (barn: Barn, note: string) => {
      const read = await barn.capability.act('barn.read', { note });

      invariant(read.kind === 'done', `the note read ended ${read.kind}`);

      return read.value;
    },

    // Stops a restore at the point and leaves the folder as a kill there would. The restore's own
    // clean-up runs as the step's error unwinds, so the folder is copied before the step throws, and
    // the copy takes the folder's place once the restore has ended.
    stopRestore: async (point: StopPoint, from: string, filesDir: string | null = null) => {
      const stopped = `${folder}-stopped`;

      onTestFinished(() => {
        rmSync(stopped, { recursive: true, force: true });
      });

      const stopAt = (at: StopPoint) => {
        if (at === point) {
          cpSync(folder, stopped, { recursive: true });
          throw new Error(`the restore stopped at ${at}`);
        }
      };

      const restoring = restore(buildRequest(from, filesDir), {
        ...RESTORE_STEPS,
        restoreCopy: async (request) => {
          if (point === 'joining') {
            for (const suffix of ['', '-wal', '-shm']) {
              writeFileSync(`${request.storePath}.partial${suffix}`, 'a joined store cut short');
            }

            stopAt('joining');
          }

          const joined = await RESTORE_STEPS.restoreCopy(request);

          stopAt('joined');

          return joined;
        },
        writeMissingFiles: async (...args) => {
          const counted = await RESTORE_STEPS.writeMissingFiles(...args);

          stopAt('added-files');

          return counted;
        },
        moveStore: (joined, storePath) => {
          stopAt('moving');

          RESTORE_STEPS.moveStore(joined, storePath);

          stopAt('moved');
        },
      });

      const [ended] = await Promise.allSettled([restoring]);

      rmSync(folder, { recursive: true });
      renameSync(stopped, folder);

      return ended;
    },

    // The files beside the data path that a restore makes and removes.
    readLeftovers: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith(`${basename(dataPath)}${RESTORE_STAGE_PREFIX}`))
        .toSorted(),
    readLogs: () =>
      readdirSync(folder).filter((name) => name.endsWith('-wal') || name.endsWith('-shm')),
    readFiles: (name: string) => readdirSync(join(folder, name)).toSorted(),
    readDataFile: () => readFileSync(dataPath),

    // Damages the first page of a table or an index in a file of the test's folder.
    damage: (file: string, name: string) => {
      writeDamagedPage(join(folder, file), name);
    },

    // Puts another program's database at the data path.
    writeOtherDatabase: () => {
      rmSync(dataPath);

      const other = new Database(dataPath);

      other.run('create table tools (name text)');
      other.close();
    },

    // Keeps this user out of a folder until the call that it gives back.
    lockFolder: (name: string) => {
      const path = join(folder, name);

      const unlock = () => {
        chmodSync(path, 0o700);
      };

      chmodSync(path, 0o000);

      return unlock;
    },

    // Cuts bytes off the end of a file, as a full disk or a stopped transfer leaves it.
    cutFile: (file: string, bytes: number) => {
      const path = join(folder, file);

      truncateSync(path, statSync(path).size - bytes);
    },

    // Adds a page of zeros after the end of a file.
    addPage: (file: string) => {
      appendFileSync(join(folder, file), new Uint8Array(4096));
    },

    // Grows the store and stops it, then leaves its files as a kill would part way through moving the
    // log into the store: the first page tells of the new length, and the last ones are missing.
    stopWhileMovingLog: async (barn: Barn) => {
      for (let note = 0; note < 10; note += 1) {
        await barn.capability.act('barn.note', { note: 'a long line of seeds '.repeat(200) });
      }

      const moved = join(folder, 'moved.db');
      const log = readFileSync(`${dataPath}-wal`);

      copyFileSync(dataPath, moved);
      writeFileSync(`${moved}-wal`, log);

      const bytesBefore = statSync(moved).size;

      await barn.stop();

      // The last close moves the whole log into the file.
      const mover = new Database(moved);

      mover.query('select count(*) from sqlite_schema').get();
      mover.close();

      invariant(statSync(moved).size > bytesBefore, 'the notes made the store longer');
      renameSync(moved, dataPath);
      truncateSync(dataPath, bytesBefore);
      writeFileSync(`${dataPath}-wal`, log);
    },
    clearFile: (file: string) => {
      writeFileSync(join(folder, file), '');
    },

    // Each copy an upgrade took beside the data path, with its files, in name order.
    readUpgradeCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .toSorted()
        .map((name) => readdirSync(join(folder, name)).toSorted()),

    // Before backups kept their own keys, a successful upgrade left just the data
    // with a four-column mark.
    writeEarlierCopy: (name: string) => {
      const data = new Database(join(folder, name, COPY_FILES.data));

      try {
        data.run(`alter table ${COPY_MARK_TABLE} drop column apart_rows`);
      } finally {
        data.close();
      }

      rmSync(join(folder, name, COPY_FILES.apart));
    },

    // Leaves a backup's two marks as releases before the count of the keys wrote them.
    makeUncounted: (name: string) => {
      for (const file of [COPY_FILES.data, COPY_FILES.apart]) {
        const copy = new Database(join(folder, name, file));

        copy.run(`alter table ${COPY_MARK_TABLE} drop column apart_rows`);
        copy.close();
      }
    },

    writeInvalidUpgradeTag: (name: string) => {
      const keys = new Database(join(folder, name, COPY_FILES.apart), { create: false });

      try {
        keys.run(`alter table ${COPY_MARK_TABLE} drop column ${UPGRADE_COPY_COLUMN}`);

        keys.run(
          `alter table ${COPY_MARK_TABLE} add column ${UPGRADE_COPY_COLUMN} integer default 0`,
        );
      } finally {
        keys.close();
      }
    },

    // Takes the key of one note's event out of a backup's keys.
    removeKey: (name: string) => {
      seedLostCopyKey(join(folder, name), 'barn.noted');
    },
    readWayBack: (reason = 'projection') => readWayBack({ dataPath, reason }),
    readNewestUpgradeCopyName: () => {
      const name = readdirSync(folder)
        .filter((entry) => entry.startsWith('nixie.db.schema-'))
        .toSorted()
        .at(-1);

      invariant(name !== undefined, 'a start upgraded nixie.db and copied it first');

      return name;
    },
    readUpgradeCopyName: () => {
      const name = readdirSync(folder).find((entry) => entry.startsWith('nixie.db.schema-'));

      invariant(name !== undefined, 'a start upgraded nixie.db and copied it first');

      return name;
    },

    // The newest line of history a backup's store was on, from the backup's own mark.
    readNewestLine: async (name: string) => {
      const opened = await openSqliteStore(join(folder, name, COPY_FILES.data), {
        log: () => {},
      });

      invariant(opened.kind === 'opened', `the backup did not open: ${opened.kind}`);

      const mark = await opened.store.readCopyMark();

      await opened.store.close();

      invariant(mark !== null, 'the backup carries its mark');

      return mark.lines.at(-1)?.lineID;
    },
    removeStore: () => {
      for (const suffix of ['', '-wal', '-shm']) {
        rmSync(`${dataPath}${suffix}`, { force: true });
      }
    },
    writeLeftLog: () => {
      writeFileSync(`${dataPath}-wal`, 'a log the old store left');
      writeFileSync(`${dataPath}-shm`, 'its index');
    },

    // Another process that holds a read open on the store until the test ends.
    openReader: () => {
      const reader = openBusyReader(dataPath);

      onTestFinished(() => {
        reader.release();
      });
    },

    moveFolder: (from: string, to: string) => {
      renameSync(join(folder, from), join(folder, to));
    },

    // a folder of the test's folder holding these files, as the folder storage keeps files
    writeFilesFolder: (name: string, files: Readonly<Record<string, string>>) => {
      mkdirSync(join(folder, name), { recursive: true });

      for (const [file, text] of Object.entries(files)) {
        writeFileSync(join(folder, name, file), text);
      }

      return join(folder, name);
    },
    removeFile: (name: string) => {
      rmSync(join(folder, name));
    },

    // each file in a folder of the test's folder, with its text
    readTexts: (name: string) =>
      Object.fromEntries(
        readdirSync(join(folder, name))
          .toSorted()
          .map((file) => [file, readFileSync(join(folder, name, file), 'utf8')]),
      ),

    // a symlink in the test's folder to another of its folders
    linkFolder: (name: string, target: string) => {
      symlinkSync(join(folder, target), join(folder, name));
    },
  };
}

test('it restores both notes from the backup despite a later forget and starts held', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();
  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({
    backedUp: notes.backedUp.kind,
    ended,
    gone: await ctx.readIsErased(restored, notes.gone),
    kept: await ctx.readIsErased(restored, notes.kept),
    holds: await restored.readHolds(),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    backedUp: 'written',
    ended: 'held',
    gone: false,
    kept: false,
    holds: ['kernel.restored'],
    leftovers: [],
  });
});

test('it never fills a missing snapshot key from a live store that still has it', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  await ctx.backup('after');
  await ctx.restore('saved');

  const live = await ctx.start(3000);
  const before = await ctx.readIsErased(live, notes.gone);

  await live.stop();

  const ended = await ctx.restore('after');
  const restored = await ctx.start(4000);

  expect({
    before,
    ended,
    gone: await ctx.readIsErased(restored, notes.gone),
    kept: await ctx.readIsErased(restored, notes.kept),
  }).toStrictEqual({ before: false, ended: 'held', gone: true, kept: false });
});

test('it uses the backup keys across an upgrade, migrates the restored data and keeps both copies', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget({
    before: { isUpgradeCopied: true },
    after: { isUpgradeCopied: true, sheds: 1 },
  });

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000, { isUpgradeCopied: true, sheds: 1 });

  expect({
    ended,
    gone: await ctx.readIsErased(restored, notes.gone),
    kept: await ctx.readIsErased(restored, notes.kept),
    holds: await restored.readHolds(),
    copies: ctx.readUpgradeCopies(),
  }).toStrictEqual({
    ended: 'held',
    gone: false,
    kept: false,
    holds: ['kernel.restored'],
    copies: [
      ['keys.db', 'nixie.db'],
      ['keys.db', 'nixie.db'],
    ],
  });
});

test('it restores the upgrade snapshot with its original keys after a later forget', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });
  const gone = await ctx.writeNote(original, 'the gate code');
  const kept = await ctx.writeNote(original, 'buy seed');

  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await ctx.forget(upgraded, gone);
  await upgraded.stop();

  const copy = ctx.readUpgradeCopyName();
  const files = ctx.readFiles(copy);

  const ended = await ctx.restore(copy);
  const restored = await ctx.start(3000, { sheds: 1 });

  expect({
    files,
    ended,
    gone: await ctx.readIsErased(restored, gone),
    kept: await ctx.readIsErased(restored, kept),
  }).toStrictEqual({ files: ['keys.db', 'nixie.db'], ended: 'held', gone: false, kept: false });
});

test('it restores a marked local upgrade copy after the damaged store is moved aside', async () => {
  const ctx = setupTest();
  const filesDir = ctx.writeFilesFolder('kept-files', { beans: 'a picture' });

  const original = await ctx.start(1000, { isUpgradeCopied: true });
  const kept = await ctx.writeNote(original, 'buy seed');

  await original.stop();

  await expect(ctx.startFailingUpgrade(2000)).rejects.toThrow('the disk is full');

  writeFileSync(ctx.dataPath, 'a damaged store');

  ctx.moveFolder('nixie.db', 'damaged.db');

  const ended = await ctx.restore(ctx.readUpgradeCopyName(), openWriterLock, filesDir, () =>
    Promise.resolve([{ name: 'beans', sealedBytes: 9 }]),
  );

  const restored = await ctx.start(3000);

  expect({
    ended,
    holds: await restored.readHolds(),
    erased: await ctx.readIsErased(restored, kept),
    files: ctx.readTexts('kept-files'),
  }).toStrictEqual({
    ended: 'held',
    holds: ['kernel.restored'],
    erased: false,
    files: { beans: 'a picture' },
  });
});

test('it preserves a user-saved upgrade copy in a folder named like an unfinished copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await upgraded.stop();

  const folder = dirname(ctx.dataPath);
  const saved = 'nixie.db.schema-500.partial';

  cpSync(join(folder, ctx.readUpgradeCopyName()), join(folder, saved), { recursive: true });

  await ctx.start(3000, { isUpgradeCopied: true, sheds: 1 });

  expect(existsSync(join(folder, saved, COPY_FILES.data))).toBe(true);
  expect(existsSync(join(folder, saved, COPY_FILES.apart))).toBe(true);
});

test('it recognizes a local upgrade copy when the upgrade was killed just after renaming it', async () => {
  const ctx = setupTest();
  const filesDir = ctx.writeFilesFolder('kept-files', { beans: 'a picture' });

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await original.stop();

  await expect(ctx.startFailingUpgrade(2000)).rejects.toThrow('the disk is full');

  const copy = ctx.readUpgradeCopyName();
  const folder = realpathSync(join(dirname(ctx.dataPath), copy));
  const identity = formatStageIdentity(lstatSync(folder, { bigint: true }), `${folder}.partial`);

  writeFileSync(join(folder, UPGRADE_STAGE_MARK), identity);

  const ended = await ctx.restore(copy, openWriterLock, filesDir, () =>
    Promise.resolve([{ name: 'beans', sealedBytes: 9 }]),
  );

  expect(ended).toBe('put-back');
});

test('it preserves a complete upgrade copy moved back to its original partial path', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await original.stop();

  await expect(ctx.startFailingUpgrade(2000)).rejects.toThrow('the disk is full');

  const folder = realpathSync(join(dirname(ctx.dataPath), ctx.readUpgradeCopyName()));
  const partial = `${folder}.partial`;
  const identity = formatStageIdentity(lstatSync(folder, { bigint: true }), partial);

  ctx.removeFile('nixie.db.upgrading');

  writeFileSync(join(folder, UPGRADE_STAGE_MARK), identity);
  renameSync(folder, partial);

  await ctx.start(3000, { isUpgradeCopied: true, sheds: 1 });

  expect(ctx.readUpgradeCopies()).toStrictEqual([
    ['keys.db', 'nixie.db'],
    [UPGRADE_STAGE_MARK, 'keys.db', 'nixie.db'],
  ]);
});

test('it refuses an earlier keyless upgrade copy and keeps the live store', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await upgraded.stop();

  const copy = ctx.readUpgradeCopyName();

  ctx.writeEarlierCopy(copy);

  const before = ctx.readDataFile();

  const ended = await ctx.restore(copy);

  expect({
    ended,
    reason: ctx.lines.at(-1),
    storeKept: ctx.readDataFile().equals(before),
  }).toStrictEqual({
    ended: 'refused',
    reason: expect.stringMatching(/^refused no-keys:/u),
    storeKept: true,
  });
});

test('it restores a complete copy with an invalid upgrade tag under the ordinary hold', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startFailingUpgrade(2000)).rejects.toThrow('the disk is full');

  const copy = ctx.readUpgradeCopyName();

  ctx.writeInvalidUpgradeTag(copy);

  const ended = await ctx.restore(copy);

  expect(ended).toBe('held');
});

test('it refuses a paired upgrade copy missing its keys even when the upgrade failed', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const copy = ctx.readUpgradeCopyName();

  ctx.removeFile(join(copy, COPY_FILES.apart));

  const ended = await ctx.restore(copy);

  expect(ended).toBe('refused');
  expect(ctx.lines.at(-1)).toStartWith('refused no-keys:');
});

test.each([
  { name: 'after a migration', sheds: 1 },
  { name: 'with no migration', sheds: 0 },
])('it opens a store that was put back after its rebuild was refused $name', async (row) => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });
  const kept = await ctx.writeNote(original, 'buy seed');

  await original.stop();

  await expect(ctx.startUnreadable(2000, row.sheds)).rejects.toThrow('no usable words');

  const ended = await ctx.restore(ctx.readUpgradeCopyName());
  const restored = await ctx.start(3000);

  expect({
    ended,
    kept: await ctx.readIsErased(restored, kept),
    holds: await restored.readHolds(),
  }).toStrictEqual({
    ended: 'put-back',
    kept: false,
    holds: [],
  });
});

test('it asks nothing about a waiting send after a failed upgrade is put back, and sends it once', async () => {
  const ctx = setupTest();
  const posted: string[] = [];

  const post = (key: string) => {
    posted.push(key);

    return Promise.resolve('posted');
  };

  const original = await ctx.start(1000, { isUpgradeCopied: true, post });

  await ctx.writeNote(original, 'buy seed');
  await original.capability.act('kernel.pause', {});
  await original.capability.act('barn.post', { letter: 'north' });
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  await ctx.restore(ctx.readUpgradeCopyName());

  const restored = await ctx.start(3000, { post });
  const holds = await restored.readHolds();

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual(['done']);
  });

  expect({
    holds,
    questions: await restored.readQuestions(),
    posted: posted.length,
  }).toStrictEqual({ holds: ['kernel.paused'], questions: [], posted: 1 });
});

test('it asks before retrying mail forgotten after the snapshot', async () => {
  const ctx = setupTest();
  const posted: string[] = [];

  const post = (key: string) => {
    posted.push(key);

    return Promise.resolve('posted');
  };

  const original = await ctx.start(1000, { post });

  await original.capability.act('kernel.pause', {});

  const mail = await original.capability.act('barn.post', { letter: 'north' });

  invariant('actionID' in mail, 'the mail has an action');

  await original.stop();
  await ctx.backup('saved');

  const live = await ctx.start(2000, { post });

  await live.capability.act('kernel.forget', {
    subject: { type: 'kernel.action', id: mail.actionID },
  });

  await live.stop();
  await ctx.restore('saved');

  const restored = await ctx.start(3000, { post });
  const questions = await restored.readQuestions();
  const forgotten = await restored.countForgotten();

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual(['unknown']);
  });

  expect({
    questions,
    asked: await restored.readQuestions(),
    posted,
    forgotten,
  }).toStrictEqual({ questions: [], asked: ['unknown-send'], posted: [], forgotten: 0 });
});

test('it expires the copied send question even if the live store later withdrew it', async () => {
  const ctx = setupTest();
  const posted: string[] = [];

  const post = (key: string) => {
    posted.push(key);

    return Promise.reject(new Error('the post office is shut'));
  };

  const original = await ctx.start(1000, { post });
  const mail = await original.capability.act('barn.post', { letter: 'north' });

  invariant('actionID' in mail, 'the mail has an action');

  await waitFor(async () => {
    const asked = await original.readQuestions();

    expect(asked).toHaveLength(1);
  });

  await original.stop();
  await ctx.backup('saved');

  const live = await ctx.start(2000, { post });

  await live.capability.act('kernel.forget', {
    subject: { type: 'kernel.action', id: mail.actionID },
  });

  await live.stop();
  await ctx.restore('saved');

  const restored = await ctx.start(3000, { post });

  const questions = {
    open: await restored.readQuestions('open'),
    expired: await restored.readQuestions('expired'),
    withdrawn: await restored.readQuestions('withdrawn'),
  };

  expect({ questions, posted: posted.length }).toStrictEqual({
    questions: { open: [], expired: [expect.any(String)], withdrawn: [] },
    posted: 1,
  });
});

test('it starts held when another restore came after the copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved');

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const copy = ctx.readUpgradeCopyName();

  await ctx.restore('saved');
  await ctx.restore(copy);

  const restored = await ctx.start(3000);
  const holds = await restored.readHolds();

  expect(holds).toStrictEqual(['kernel.restored']);
});

test('it starts held if an earlier release wrote after the marked upgrade copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 0)).rejects.toThrow('no usable words');

  // A release without the upgrade hooks leaves the mark in place.
  const older = await ctx.start(3000);

  await ctx.writeNote(older, 'mend the fence');
  await older.stop();

  const ended = await ctx.restore(ctx.readUpgradeCopyName());
  const restored = await ctx.start(4000);

  expect({ ended, holds: await restored.readHolds() }).toStrictEqual({
    ended: 'held',
    holds: ['kernel.restored'],
  });
});

test('it keeps the hold of a restore that nothing had started on when the upgrade failed', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved');
  await ctx.restore('saved');

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const ended = await ctx.restore(ctx.readUpgradeCopyName());
  const restored = await ctx.start(3000);

  expect({ ended, holds: await restored.readHolds() }).toStrictEqual({
    ended: 'held',
    holds: ['kernel.restored'],
  });
});

test('it copies the store again for a second try once the older release has run and written', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 0)).rejects.toThrow('no usable words');

  const older = await ctx.start(3000, { isUpgradeCopied: true });
  const later = await ctx.writeNote(older, 'sow the peas');

  await older.stop();

  await expect(ctx.startUnreadable(4000, 1)).rejects.toThrow('no usable words');

  await ctx.restore(ctx.readNewestUpgradeCopyName());

  const restored = await ctx.start(5000);

  await ctx.forget(restored, later);

  expect({
    holds: await restored.readHolds(),
    isForgotten: await ctx.readIsErased(restored, later),
  }).toStrictEqual({ holds: [], isForgotten: true });
});

test('#readWayBack names the copy when the refused start had migrated the store', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const wayBack = await ctx.readWayBack();

  expect(wayBack).toBe(
    `The store was upgraded before this. To go back, run nixie restore --from ${join(dirname(ctx.dataPath), ctx.readUpgradeCopyName())} --yes with this release. Before starting the old release, save complete copies of the schema folders outside the store directory. The old server can remove their keys.`,
  );
});

test('#readWayBack asks for a complete backup when a failed upgrade names an unverified copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  ctx.writeInvalidUpgradeTag(ctx.readUpgradeCopyName());

  const wayBack = await ctx.readWayBack();

  expect(wayBack).toBe(
    'The store was upgraded before this. The marked upgrade copy could not be verified. Restore a complete backup taken before the upgrade.',
  );
});

test('#readWayBack names the copy when the older release meets the store that a failed upgrade migrated', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const wayBack = await ctx.readWayBack('newer-store');

  expect(wayBack).toStartWith('The store was upgraded before this. To go back, run nixie restore');
});

test('#readWayBack says to start the old release when the upgrade had no room', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();

  const wayBack = await ctx.readWayBack('no-room');

  expect(wayBack).toBe(
    'Nothing in the store was changed. Before starting the old release, save complete copies of the schema folders outside the store directory. The old server can remove their keys.',
  );
});

test('#readWayBack says nothing about a refusal that no release change causes', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();

  const wayBack = await ctx.readWayBack('key');

  expect(wayBack).toBeNull();
});

test('#readWayBack names no copy when the refused start changed nothing, and the older release starts', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 0)).rejects.toThrow('no usable words');

  const wayBack = await ctx.readWayBack();
  const older = await ctx.start(3000);

  expect({ wayBack, holds: await older.readHolds() }).toStrictEqual({
    wayBack:
      'Nothing in the store was changed. Before starting the old release, save complete copies of the schema folders outside the store directory. The old server can remove their keys.',
    holds: [],
  });
});

test.each([true, false])(
  'it refuses a paired copy missing keys, live store present: %s',
  async (hasLive) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    ctx.removeFile(join('saved', 'keys.db'));

    if (!hasLive) {
      ctx.removeStore();
    }

    const ended = await ctx.restore('saved');

    expect({ ended, lines: ctx.lines, hasStore: existsSync(ctx.dataPath) }).toStrictEqual({
      ended: 'refused',
      lines: [expect.stringMatching(/^refused no-keys: .* holds no keys\.db/u)],
      hasStore: hasLive,
    });
  },
);

test("it restores with the backup's own keys when no store is at the data path, so a forgotten note comes back", async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  ctx.removeStore();

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({
    ended,
    lines: ctx.lines,
    gone: await ctx.readIsErased(restored, notes.gone),
    kept: await ctx.readIsErased(restored, notes.kept),
    holds: await restored.readHolds(),
  }).toStrictEqual({
    ended: 'held',
    lines: [
      expect.stringMatching(
        /^warning: there is no store at .*, so the restore replaces nothing; anything you forgot after the backup can come back$/u,
      ),
    ],
    gone: false,
    kept: false,
    holds: ['kernel.restored'],
  });
});

test("it backs up only the store, never the keys of a killed upgrade's copy beside it", async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'the gate code');
  await original.stop();

  const failed = ctx.start(2000, {
    isUpgradeCopied: true,
    sheds: 1,
    wrap: (store) => ({
      ...store,
      runMigrations: (owners, atMs) =>
        owners.some((owner) => owner.name === 'barn')
          ? Promise.reject(new Error('the disk is full'))
          : store.runMigrations(owners, atMs),
    }),
  });

  await expect(failed).toReject();

  const written = await ctx.backup('saved');

  expect({
    backedUp: written.kind,
    upgradeCopy: ctx.readFiles(ctx.readUpgradeCopyName()),
    backup: ctx.readFiles('saved'),
  }).toStrictEqual({
    backedUp: 'written',
    upgradeCopy: ['keys.db', 'nixie.db'],
    backup: ['keys.db', 'nixie.db'],
  });
});

test("it copies the restored store at its first upgrade, never the copy a killed upgrade's mark names", async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved');

  const failed = ctx.start(2000, {
    isUpgradeCopied: true,
    sheds: 1,
    wrap: (store) => ({
      ...store,
      runMigrations: (owners, atMs) =>
        owners.some((owner) => owner.name === 'barn')
          ? Promise.reject(new Error('the disk is full'))
          : store.runMigrations(owners, atMs),
    }),
  });

  await expect(failed).toReject();

  await ctx.restore('saved');
  await ctx.start(3000, { isUpgradeCopied: true, sheds: 1 });

  expect(ctx.readUpgradeCopies()).toStrictEqual([
    ['keys.db', 'nixie.db'],
    ['keys.db', 'nixie.db'],
  ]);
});

test("it keeps a failed upgrade's copy and its keys when a restore stops before the swap", async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved');

  await expect(ctx.startFailingUpgrade(2000)).toReject();

  await ctx.stopRestore('moving', 'saved');

  await expect(ctx.startFailingUpgrade(3000)).toReject();

  expect(ctx.readUpgradeCopies()).toStrictEqual([['keys.db', 'nixie.db']]);
});

test("it copies the restored store at its first upgrade when a restore stops after the swap, never the old store's marked copy", async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved');

  await expect(ctx.startFailingUpgrade(2000)).toReject();

  await ctx.stopRestore('moved', 'saved');
  await ctx.start(3000, { isUpgradeCopied: true, sheds: 1 });

  expect(ctx.readUpgradeCopies()).toStrictEqual([
    ['keys.db', 'nixie.db'],
    ['keys.db', 'nixie.db'],
  ]);
});

test('it removes a log left beside the data path, so it never replays into the restored store', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.removeStore();
  ctx.writeLeftLog();

  const ended = await ctx.restore('saved');

  expect({ ended, logs: ctx.readLogs() }).toStrictEqual({ ended: 'held', logs: [] });
});

test('it restores a newer backup over a store previously restored from an older one', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('older');

  const busy = await ctx.start(2000);

  await ctx.writeNote(busy, 'mend the fence');
  await ctx.writeNote(busy, 'paint the shed');
  await busy.stop();
  await ctx.backup('newer');
  await ctx.restore('older');

  const ended = await ctx.restore('newer');
  const restored = await ctx.start(3000);

  expect({
    ended,
    holds: await restored.readHolds(),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'held',
    holds: ['kernel.restored'],
    leftovers: [],
  });
});

test('it lets no other user read the restored store when something opened the backup to all', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const saved = join(ctx.dataPath, '..', 'saved');

  chmodSync(join(saved, 'nixie.db'), 0o644);
  chmodSync(join(saved, 'keys.db'), 0o644);

  const ended = await ctx.restore('saved');

  expect({ ended, mode: statSync(ctx.dataPath).mode & 0o777 }).toStrictEqual({
    ended: 'held',
    mode: 0o600,
  });
});

test('it restores a complete backup without taking any keys from another installation', async () => {
  const ctx = setupTest();
  const other = join(ctx.dataPath, '..', 'other.db');

  const elsewhere = await startBarnHost({
    path: other,
    atMs: 1000,
    retry: { kind: 'never' },
    post: () => Promise.resolve('posted'),
  });

  await elsewhere.stop();
  await ctx.backup('saved', other);

  const live = await ctx.start(1000);

  await ctx.writeNote(live, 'buy seed');
  await live.stop();

  const ended = await ctx.restore('saved');

  expect(ended).toBe('held');
});

test('it refuses when a store appears at the data path while it waits for the lock, and leaves that store as it was', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const before = ctx.readDataFile();

  ctx.moveFolder('nixie.db', 'elsewhere.db');

  const ended = await ctx.restore('saved', (path) => {
    ctx.moveFolder('elsewhere.db', 'nixie.db');

    return openWriterLock(path);
  });

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-changed: a store appeared at .* since the restore warned you; run the restore again/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it refuses while another process has the store open, and keeps the log that holds its last writes', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.openReader();

  const live = await ctx.start(3000);
  const late = await ctx.writeNote(live, 'oil the hinge');

  await live.stop();

  const before = ctx.readLogs().toSorted();

  const ended = await ctx.restore('saved');

  expect({
    before,
    ended,
    line: ctx.lines.at(-1),
    logs: ctx.readLogs().toSorted(),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    before: ['nixie.db-shm', 'nixie.db-wal'],
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-open: another process has .* open; close it, then run the restore again$/u,
    ),
    logs: ['nixie.db-shm', 'nixie.db-wal'],
    leftovers: [],
  });

  const after = await ctx.start(4000);
  const isLateErased = await ctx.readIsErased(after, late);

  expect(isLateErased).toBe(false);
});

test.each([{ locks: 'whole-store' }, { locks: 'writes' }] as const)(
  'it refuses as store-locked while another program locks the $locks, and keeps the store',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    const before = ctx.readDataFile();

    onTestFinished(openLockHolder(ctx.dataPath, row.locks).close);

    const ended = await ctx.restoreImpatiently('saved');

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept: ctx.readDataFile().equals(before),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      ended: 'refused',
      line: `refused store-locked: ${ctx.dataPath} is locked by another program, such as a database tool; try again once it has ended`,
      isKept: true,
      leftovers: [],
    });
  },
);

test('it refuses a store this user cannot read, and says to check that', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  chmodSync(ctx.dataPath, 0o000);

  const ended = await ctx.restore('saved');

  expect({ ended, line: ctx.lines.at(-1), leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*; check that this user can read and write the store and its folder, and that the disk has room, then try again$/u,
    ),
    leftovers: [],
  });
});

test('it refuses while the store is not a database, and says how to move it aside', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  writeFileSync(ctx.dataPath, 'these bytes are not a database file, only plain text');

  const ended = await ctx.restore('saved');

  expect({ ended, line: ctx.lines.at(-1), leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*; to restore, move the store aside first with every file whose path starts with .*nixie\.db, such as .*nixie\.db-wal; anything you forgot after the backup can come back$/u,
    ),
    leftovers: [],
  });
});

test('it refuses a backup that was cut before it was whole', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved');

  ctx.moveFolder('saved', 'saved.partial');

  const ended = await ctx.restore('saved.partial');

  expect({ ended, lines: ctx.lines.slice(-1) }).toStrictEqual({
    ended: 'refused',
    lines: [expect.stringMatching(/^refused no-backup: .*saved\.partial holds no whole backup/u)],
  });
});

test('it refuses a backup that was cut before it was whole when named through a symlink', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved');

  ctx.moveFolder('saved', 'saved.partial');
  ctx.linkFolder('latest', 'saved.partial');

  const ended = await ctx.restore('latest');

  expect({ ended, lines: ctx.lines.slice(-1) }).toStrictEqual({
    ended: 'refused',
    lines: [expect.stringMatching(/^refused no-backup: .*latest holds no whole backup/u)],
  });
});

test('it starts a new line of history at each restore of one backup', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved');
  await ctx.restore('saved');
  await ctx.backup('first');
  await ctx.restore('saved');
  await ctx.backup('second');

  const lines = [
    await ctx.readNewestLine('saved'),
    await ctx.readNewestLine('first'),
    await ctx.readNewestLine('second'),
  ];

  expect(new Set(lines).size).toBe(3);
});

test.each([
  { name: 'at the old staging path', subfolder: '' },
  { name: 'inside the old staging path', subfolder: 'kept-files' },
])('it preserves the configured files folder $name through a symlink', async (row) => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const stage = 'nixie.db.restoring-a1B2c3';
  const kept = join(stage, row.subfolder);

  ctx.writeFilesFolder(stage, { '.nixie-restore': '' });
  ctx.writeFilesFolder(kept, { attachment: 'a picture of the beans' });
  ctx.linkFolder('files-alias', kept);

  const filesDir = join(dirname(ctx.dataPath), 'files-alias');

  const ended = await ctx.restore('saved', openWriterLock, filesDir);

  expect({ ended, attachment: readFileSync(join(filesDir, 'attachment'), 'utf8') }).toStrictEqual({
    ended: 'held',
    attachment: 'a picture of the beans',
  });
});

test('it preserves preexisting files beside the store when startup sees an old restore marker', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const stage = 'nixie.db.restoring-a1B2c3';
  const stagePath = join(dirname(ctx.dataPath), stage);

  ctx.writeFilesFolder(stage, { '.nixie-restore': '', 'nixie.db': 'a list of seeds' });

  const kept = ctx.writeFilesFolder(join(stage, 'kept-files'), {
    attachment: 'a picture of the beans',
  });

  await ctx.start(3000, { isUpgradeCopied: true });

  expect({
    nested: readFileSync(join(kept, 'attachment'), 'utf8'),
    sibling: readFileSync(join(stagePath, 'nixie.db'), 'utf8'),
  }).toStrictEqual({ nested: 'a picture of the beans', sibling: 'a list of seeds' });
});

test.each(['startup', 'retry'])(
  'it preserves a restore stage used as the files folder at %s',
  async (when) => {
    const ctx = setupTest();
    const filesDir = ctx.writeFilesFolder('kept-files', {});

    await ctx.writeBackupThenForget();
    await ctx.killRestore('restoreCopy', 'saved', filesDir);

    const [stage] = ctx.readLeftovers();

    invariant(stage !== undefined, 'the killed restore left a stage');

    ctx.linkFolder('files-alias', stage);

    const alias = join(dirname(ctx.dataPath), 'files-alias');
    const backup = join(alias, COPY_FILES.data);
    const before = readFileSync(backup);

    const clean = {
      startup: () => ctx.start(3000, { isUpgradeCopied: true, filesDir: alias }),
      retry: () => ctx.restore('saved', openWriterLock, alias),
    };

    await clean[when]();

    expect(readFileSync(backup).equals(before)).toBe(true);
  },
);

test.each([{ point: 'joined' }, { point: 'joining' }] as const)(
  'it starts the live store with a directory left by a restore stopped at $point',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget({ before: { isUpgradeCopied: true } });
    await ctx.stopRestore(row.point, 'saved');

    const left = ctx.readLeftovers();

    const started = await ctx.start(3000, { isUpgradeCopied: true });

    expect({ left, after: ctx.readLeftovers(), holds: await started.readHolds() }).toStrictEqual({
      left: [expect.stringMatching(/^nixie\.db\.restoring-\w+$/u)],
      after: left,
      holds: [],
    });
  },
);

test.each([
  { point: 'joined', restored: false },
  { point: 'moving', restored: false },
  { point: 'moved', restored: true },
] as const)(
  'it leaves a whole store when stopped at $point, and a rerun restores the backup',
  async (row) => {
    const ctx = setupTest();

    const notes = await ctx.writeBackupThenForget();
    const stopped = await ctx.stopRestore(row.point, 'saved');

    const left = ctx.readLeftovers();

    const after = await ctx.start(3000);
    const holds = await after.readHolds();
    const kept = await ctx.readIsErased(after, notes.kept);

    await after.stop();

    const ended = await ctx.restore('saved');
    const rerun = await ctx.start(4000);

    expect({
      stopped,
      left,
      isRestored: holds.includes('kernel.restored'),
      kept,
      ended,
      gone: await ctx.readIsErased(rerun, notes.gone),
      rerunHolds: await rerun.readHolds(),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      stopped: {
        status: 'rejected',
        reason: new Error(`the restore stopped at ${row.point}`),
      },
      left: [expect.stringMatching(/^nixie\.db\.restoring-\w+$/u)],
      isRestored: row.restored,
      kept: false,
      ended: 'held',
      gone: false,
      rerunHolds: ['kernel.restored'],
      leftovers: left,
    });
  },
);

test('it leaves the old store whole when stopped after adding the files and before the swap, and a rerun restores the backup and replaces no file', async () => {
  const ctx = setupTest();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
    'c4d2f9e1-file': 'a recording of rain',
  });

  const original = await ctx.start(1000);

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved', ctx.dataPath, filesDir);

  const live = await ctx.start(2000);
  const late = await ctx.writeNote(live, 'mend the fence');

  await live.stop();

  ctx.removeFile(join('kept-files', 'c4d2f9e1-file'));

  ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'the live picture of the beans',
    'e9f0a2b4-file': 'a picture taken since',
  });

  const stopped = await ctx.stopRestore('added-files', 'saved', filesDir);

  const left = ctx.readLeftovers();
  const filesAfterStop = ctx.readTexts('kept-files');

  const after = await ctx.start(3000);
  const holdsAfterStop = await after.readHolds();
  const isLateErased = await ctx.readIsErased(after, late);

  await after.stop();

  const ended = await ctx.restore('saved', openWriterLock, filesDir);
  const rerun = await ctx.start(4000);

  expect({
    stopped,
    filesAfterStop,
    holdsAfterStop,
    isLateErased,
    ended,
    holds: await rerun.readHolds(),
    files: ctx.readTexts('kept-files'),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    stopped: { status: 'rejected', reason: new Error('the restore stopped at added-files') },
    filesAfterStop: {
      'b7e3c1a0-file': 'the live picture of the beans',
      'c4d2f9e1-file': 'a recording of rain',
      'e9f0a2b4-file': 'a picture taken since',
    },
    holdsAfterStop: [],
    isLateErased: false,
    ended: 'held',
    holds: ['kernel.restored'],
    files: {
      'b7e3c1a0-file': 'the live picture of the beans',
      'c4d2f9e1-file': 'a recording of rain',
      'e9f0a2b4-file': 'a picture taken since',
    },
    leftovers: left,
  });
});

test.each([
  { name: 'the event log', file: 'nixie.db', damaged: 'events_log' },
  { name: 'an index of the event log', file: 'nixie.db', damaged: 'events_log_subject' },
  { name: 'the keys', file: 'keys.db', damaged: 'events_keys' },
])(
  'it refuses a backup with a damaged page in $name, and leaves the store in place as it was',
  async (row) => {
    const ctx = setupTest();

    const notes = await ctx.writeBackupThenForget();

    ctx.damage(join('saved', row.file), row.damaged);

    const before = ctx.readDataFile();

    const ended = await ctx.restore('saved');

    const isKept = ctx.readDataFile().equals(before);

    const live = await ctx.start(3000);

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept,
      isNoteErased: await ctx.readIsErased(live, notes.kept),
      holds: await live.readHolds(),
      backup: ctx.readFiles('saved'),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      ended: 'refused',
      line: expect.stringMatching(
        new RegExp(
          `^refused backup-damaged: the ${row.file} in .*saved is damaged: .+; nothing`,
          'u',
        ),
      ),
      isKept: true,
      isNoteErased: false,
      holds: [],
      backup: ['keys.db', 'nixie.db'],
      leftovers: [],
    });
  },
);

test('it refuses a backup whose keys were cut to an empty file, and leaves the store in place as it was', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.clearFile(join('saved', 'keys.db'));

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused backup-damaged: the keys\.db in .*saved is damaged: the file is empty; nothing/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it refuses a backup with damaged keys when there is no store, and makes none', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.removeStore();
  ctx.damage(join('saved', 'keys.db'), 'events_keys');

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    hasStore: existsSync(ctx.dataPath),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(/^refused backup-damaged: the keys\.db in .*saved is damaged: /u),
    hasStore: false,
    leftovers: [],
  });
});

test('it says to move a store with a damaged page aside, and leaves it as it was', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.damage('nixie.db', 'events_log');

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .* move the store aside first with every file whose path starts with /u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test.each([
  { file: 'nixie.db', cutBytes: 1 },
  { file: 'nixie.db', cutBytes: 50 },
  { file: 'nixie.db', cutBytes: 300 },
  { file: 'nixie.db', cutBytes: 5000 },
  { file: 'keys.db', cutBytes: 1 },
  { file: 'keys.db', cutBytes: 50 },
  { file: 'keys.db', cutBytes: 300 },
  { file: 'keys.db', cutBytes: 5000 },
])(
  'it refuses a backup whose $file lost its last $cutBytes bytes, and leaves the store in place as it was',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    ctx.cutFile(join('saved', row.file), row.cutBytes);

    const before = ctx.readDataFile();

    const ended = await ctx.restore('saved');

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept: ctx.readDataFile().equals(before),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      ended: 'refused',
      line: expect.stringMatching(
        new RegExp(
          `^refused backup-damaged: the ${row.file} in .*saved is damaged: the file was cut short, to \\d+ of its \\d+ bytes; nothing was restored, and the store at .* stays as it was\\. Restore another backup$`,
          'u',
        ),
      ),
      isKept: true,
      leftovers: [],
    });
  },
);

test.each([
  { file: 'nixie.db', cutBytes: 1 },
  { file: 'nixie.db', cutBytes: 50 },
  { file: 'nixie.db', cutBytes: 300 },
  { file: 'nixie.db', cutBytes: 5000 },
  { file: 'keys.db', cutBytes: 1 },
  { file: 'keys.db', cutBytes: 50 },
  { file: 'keys.db', cutBytes: 300 },
  { file: 'keys.db', cutBytes: 5000 },
])(
  'it refuses a backup whose $file lost its last $cutBytes bytes when there is no store, and makes none',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    ctx.removeStore();
    ctx.cutFile(join('saved', row.file), row.cutBytes);

    const ended = await ctx.restore('saved');

    expect({
      ended,
      line: ctx.lines.at(-1),
      hasStore: existsSync(ctx.dataPath),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      ended: 'refused',
      line: expect.stringMatching(
        new RegExp(
          `^refused backup-damaged: the ${row.file} in .*saved is damaged: the file was cut short, `,
          'u',
        ),
      ),
      hasStore: false,
      leftovers: [],
    });
  },
);

test('it refuses an incomplete backup even when the destination already has its missing attachment', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture', rain: 'a recording' });
  const destination = ctx.writeFilesFolder('kept-files', { beans: 'a picture already kept' });

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved', ctx.dataPath, source);

  ctx.removeFile(join('saved', 'files', 'beans'));

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved', openWriterLock, destination, () =>
    Promise.resolve([
      { name: 'beans', sealedBytes: 9 },
      { name: 'rain', sealedBytes: 11 },
    ]),
  );

  expect({
    ended,
    reason: ctx.lines.at(-1),
    databaseKept: ctx.readDataFile().equals(before),
    destination: ctx.readTexts('kept-files'),
    backup: ctx.readTexts(join('saved', 'files')),
  }).toStrictEqual({
    ended: 'refused',
    reason: expect.stringMatching(/^refused files-missing:/u),
    databaseKept: true,
    destination: { beans: 'a picture already kept' },
    backup: { rain: 'a recording' },
  });
});

test('it refuses a restore while a directory occupies a required attachment path', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture' });
  const occupied = ctx.writeFilesFolder('kept-files/beans', { note: 'keep this directory' });

  await ctx.writeBackupThenForget();
  await ctx.backup('complete', ctx.dataPath, source);

  const before = ctx.readDataFile();

  const ended = await ctx.restore('complete', openWriterLock, dirname(occupied), () =>
    Promise.resolve([{ name: 'beans', sealedBytes: 9 }]),
  );

  expect({
    ended,
    reason: ctx.lines.at(-1),
    storeKept: ctx.readDataFile().equals(before),
    files: ctx.readTexts('kept-files/beans'),
  }).toStrictEqual({
    ended: 'refused',
    reason: expect.stringMatching(/^refused files-missing: /u),
    storeKept: true,
    files: { note: 'keep this directory' },
  });
});

test('it refuses a restore when a directory takes a required attachment path before copying', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture' });
  const destination = ctx.writeFilesFolder('kept-files', {});

  await ctx.writeBackupThenForget();
  await ctx.backup('complete', ctx.dataPath, source);

  const before = ctx.readDataFile();

  const restored = await restoreBackup(
    {
      ...ctx.buildRequest('complete', destination),
      listKeptFiles: () => Promise.resolve([{ name: 'beans', sealedBytes: 9 }]),
    },
    {
      ...RESTORE_STEPS,
      writeMissingFiles: (...args) => {
        ctx.writeFilesFolder('kept-files/beans', { note: 'keep this directory' });

        return RESTORE_STEPS.writeMissingFiles(...args);
      },
    },
  );

  expect({
    restored,
    storeKept: ctx.readDataFile().equals(before),
    files: ctx.readTexts('kept-files/beans'),
  }).toStrictEqual({
    restored: { kind: 'refused', reason: 'files-missing', detail: expect.any(String) },
    storeKept: true,
    files: { note: 'keep this directory' },
  });
});

test('it refuses a backup whose files folder links to the destination', async () => {
  const ctx = setupTest();
  const destination = ctx.writeFilesFolder('kept-files', { beans: 'a picture already kept' });

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved');

  ctx.linkFolder(join('saved', 'files'), 'kept-files');

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved', openWriterLock, destination, () =>
    Promise.resolve([{ name: 'beans', sealedBytes: 9 }]),
  );

  expect({ ended, storeKept: ctx.readDataFile().equals(before) }).toStrictEqual({
    ended: 'refused',
    storeKept: true,
  });
});

test('it restores a set that an earlier release staged for its backup job, and leaves the set as it was', async () => {
  const ctx = setupTest();
  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  const original = await ctx.start(1000);
  const kept = await ctx.writeNote(original, 'buy seed');

  await original.stop();
  await ctx.backup('000000000041', ctx.dataPath, filesDir);

  ctx.makeUncounted('000000000041');
  ctx.writeFilesFolder('000000000041', { 'manifest.json': '{"format":1,"set":41}', complete: '' });
  ctx.removeStore();
  ctx.removeFile(join('kept-files', 'b7e3c1a0-file'));

  const ended = await ctx.restore('000000000041', openWriterLock, filesDir, () =>
    Promise.resolve([{ name: 'b7e3c1a0-file', sealedBytes: 9 }]),
  );

  const restored = await ctx.start(2000);

  expect({
    ended,
    isErased: await ctx.readIsErased(restored, kept),
    files: ctx.readTexts('kept-files'),
    set: ctx.readFiles('000000000041'),
  }).toStrictEqual({
    ended: 'held',
    isErased: false,
    files: { 'b7e3c1a0-file': 'a picture' },
    set: ['complete', 'files', 'keys.db', 'manifest.json', 'nixie.db'],
  });
});

test('it refuses a backup whose keys lack a row, and leaves the store in place as it was', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.removeKey('saved');

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused apart-incomplete: the backup's keys\.db doesn't hold as many keys as the backup recorded/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it restores a complete ordinary backup with matching marks that have no key count', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  ctx.makeUncounted('saved');

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({
    ended,
    erased: await ctx.readIsErased(restored, notes.gone),
    holds: await restored.readHolds(),
  }).toStrictEqual({
    ended: 'held',
    erased: false,
    holds: ['kernel.restored'],
  });
});

test('it refuses keys from a different uncounted backup on the same line', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();
  await ctx.backup('later');

  ctx.makeUncounted('saved');
  ctx.makeUncounted('later');

  const folder = dirname(ctx.dataPath);

  copyFileSync(join(folder, 'later', COPY_FILES.apart), join(folder, 'saved', COPY_FILES.apart));

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    detail: ctx.lines.at(-1),
    storeKept: ctx.readDataFile().equals(before),
  }).toStrictEqual({
    ended: 'refused',
    detail: expect.stringMatching(/^refused no-mark: /u),
    storeKept: true,
  });
});

test.each([{ cutBytes: 1 }, { cutBytes: 50 }, { cutBytes: 300 }, { cutBytes: 5000 }])(
  'it says to move a store that lost its last $cutBytes bytes aside, and leaves it as it was',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    ctx.cutFile('nixie.db', row.cutBytes);

    const before = ctx.readDataFile();

    const ended = await ctx.restore('saved');

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept: ctx.readDataFile().equals(before),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      ended: 'refused',
      line: expect.stringMatching(
        /^refused store-unreadable: .*nixie\.db: the file was cut short, to \d+ of its \d+ bytes; to restore, move the store aside first with every file whose path starts with /u,
      ),
      isKept: true,
      leftovers: [],
    });
  },
);

test('it restores over a store in place that has bytes after its last page', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  ctx.addPage('nixie.db');

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({ ended, isErased: await ctx.readIsErased(restored, notes.gone) }).toStrictEqual({
    ended: 'held',
    isErased: false,
  });
});

test('it restores over a store whose log still holds the pages that a killed nixie had not moved', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();
  const live = await ctx.start(3000);

  await ctx.stopWhileMovingLog(live);

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(4000);

  expect({ ended, isErased: await ctx.readIsErased(restored, notes.gone) }).toStrictEqual({
    ended: 'held',
    isErased: false,
  });
});

test('it says to move an empty store aside, and leaves it empty', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.clearFile('nixie.db');

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    bytes: ctx.readDataFile().length,
    logs: ctx.readLogs(),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*nixie\.db: the file is empty; to restore, move the store aside first/u,
    ),
    bytes: 0,
    logs: [],
    leftovers: [],
  });
});

test('it says to move a database that is no nixie store aside, and leaves it as it was', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.writeOtherDatabase();

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    logs: ctx.readLogs(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*: it holds no events_log or events_keys table; .* move the store aside first/u,
    ),
    isKept: true,
    logs: [],
  });
});

test('it says to move a store aside when the disk fails to read a part of it, and never opens it', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const opened: string[] = [];

  const ended = await ctx.restoreWith('saved', {
    readBytes: () => readEveryByte('/proc/self/mem'),
    openStore: (path, options) => {
      opened.push(path);

      return openSqliteStore(path, options);
    },
  });

  expect({ ended, line: ctx.lines.at(-1), opened }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*: EIO: i\/o error, read; .* move the store aside first/u,
    ),
    opened: [],
  });
});

test('it says why a file of the backup could not be copied, keeps the store and leaves nothing behind', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();

  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  await ctx.backup('saved', ctx.dataPath, filesDir);

  ctx.removeFile(join('kept-files', 'b7e3c1a0-file'));

  chmodSync(filesDir, 0o500);

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved', openWriterLock, filesDir);

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused restore-failed: the backup in .*saved couldn't be put in place at .*nixie\.db: EACCES: permission denied, .*; the store there stays as it was\. Put that right, then run the restore again$/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it says to make room when the disk is full, and removes the half-made store', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreWith('saved', {
    restoreCopy: (request) => {
      writeFileSync(`${request.storePath}.partial`, 'half a store');

      return Promise.reject(new DatabaseError('database or disk is full', 'SQLITE_FULL'));
    },
  });

  expect({ ended, line: ctx.lines.at(-1), leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused restore-failed: .*: database or disk is full; the store there stays as it was\. Make room on the disk, then run the restore again$/u,
    ),
    leftovers: [],
  });
});

test('it says to make room if the disk is full when SQLite reports only a failed write', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreWith('saved', {
    restoreCopy: () => Promise.reject(new DatabaseError('disk I/O error', 'SQLITE_IOERR_WRITE')),
  });

  expect({ ended, line: ctx.lines.at(-1) }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused restore-failed: .*: disk I\/O error; the store there stays as it was\. Make room on the disk if it is full, and otherwise check the disk, then run the restore again$/u,
    ),
  });
});

test('it says what to do when the writer lock cannot be taken', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreWith('saved', {
    openLock: (path) => ({ kind: 'unreadable', path, reason: 'database or disk is full' }),
  });

  expect({ ended, line: ctx.lines.at(-1) }).toStrictEqual({
    ended: 'refused',
    line: `refused store-unreadable: ${ctx.dataPath}: database or disk is full; nothing was changed. Put that right, such as by making room on a full disk or letting this user write to the store's folder, then run the restore again`,
  });
});

test('it throws on a wrong statement, which nobody can put right on the disk', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const restoring = ctx.restoreWith('saved', {
    restoreCopy: () => Promise.reject(new DatabaseError('no such table: sheds', 'SQLITE_ERROR')),
  });

  await expect(restoring).rejects.toThrow('no such table: sheds');
});

test('it says that a file named as the backup holds no backup', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restore('saved/keys.db');

  expect({ ended, line: ctx.lines.at(-1) }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(/^refused no-backup: .* name the folder that nixie backup wrote$/u),
  });
});

test('it says to move the link too when the data path is one', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.clearFile('nixie.db');
  ctx.moveFolder('nixie.db', 'elsewhere.db');
  ctx.linkFolder('nixie.db', 'elsewhere.db');

  const ended = await ctx.restore('saved');

  expect({ ended, line: ctx.lines.at(-1) }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /move the store aside first with the link at .*nixie\.db and every file whose path starts with .*elsewhere\.db, such as .*elsewhere\.db-wal; anything you forgot after the backup can come back$/u,
    ),
  });
});

test('it keeps the store and leaves nothing behind when the last step fails', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const before = ctx.readDataFile();

  const ended = await ctx.restoreWith('saved', {
    moveStore: (from, to) => {
      renameSync(from, join(to, 'no-folder'));
    },
  });

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused restore-failed: .*: ENOTDIR: .*; the store there stays as it was\. Put that right/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it says that there is still no store when a restore onto an empty host fails', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.removeStore();

  const ended = await ctx.restoreWith('saved', {
    moveStore: (from, to) => {
      renameSync(from, join(to, 'no-folder', 'nixie.db'));
    },
  });

  expect({ ended, line: ctx.lines.at(-1), hasStore: existsSync(ctx.dataPath) }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(/^refused restore-failed: .*; there is still no store there\. /u),
    hasStore: false,
  });
});

test('it counts as restored when only the clean-up after the swap fails', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreWith('saved', {
    moveStore: (from, to) => {
      renameSync(from, to);
      mkdirSync(`${to}.upgrading`);
    },
  });

  expect(ended).toBe('held');
});

test('it says why a backup in a folder that this user may not enter cannot be read', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const unlock = ctx.lockFolder('saved');

  const ended = await ctx.restore('saved');

  unlock();

  expect({ ended, line: ctx.lines.at(-1), leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused backup-unreadable: the backup in .*saved can't be read: EACCES: permission denied, .*; nothing was restored, and the store at .* stays as it was\. Put that right, such as by letting this user read the folder/u,
    ),
    leftovers: [],
  });
});

test('it says why a file of the backup cannot be read, and calls it no damage', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  chmodSync(join(ctx.dataPath, '..', 'saved', 'keys.db'), 0o000);

  const ended = await ctx.restore('saved');

  expect({ ended, line: ctx.lines.at(-1), leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused backup-unreadable: the keys\.db in .*saved can't be read: EACCES: permission denied, /u,
    ),
    leftovers: [],
  });
});

test('it refuses when the files folder holds the root key, before it warns or changes anything', async () => {
  const ctx = setupTest();
  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  linkSync(join(ctx.dataPath, '..', 'root.key'), join(filesDir, 'spare.key'));

  await ctx.writeBackupThenForget();

  const ended = await ctx.restore('saved', openWriterLock, filesDir);

  expect({ ended, lines: ctx.lines, leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    lines: [expect.stringMatching(/^refused root-key-in-folder: NIXIE_FILES_DIR is /u)],
    leftovers: [],
  });
});

test.each([
  {
    recovery: 'startup',
    run: async (ctx: ReturnType<typeof setupTest>, filesDir: string) => {
      const started = await ctx.start(2000, { isUpgradeCopied: true, filesDir });

      await started.stop();

      return 'started';
    },
    result: 'started',
    files: ['.restoring-!note', '.restoring-user'],
  },
  {
    recovery: 'a restore retry',
    run: (ctx: ReturnType<typeof setupTest>, filesDir: string) =>
      ctx.restore('saved', openWriterLock, filesDir),
    result: 'held',
    files: ['.restoring-!note', '.restoring-user', 'beans'],
  },
])('it removes staged attachments after a killed copy during $recovery', async (row) => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture of the beans' });
  const filesDir = ctx.writeFilesFolder('kept-files', { '.restoring-!note': 'a planting date' });
  const kept = ctx.writeFilesFolder('kept-files/.restoring-user', { notes: 'a list of seeds' });

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved', ctx.dataPath, source);

  const exit = await ctx.killRestore('copyAttachment', 'saved', filesDir);

  expect({ exit, published: existsSync(join(filesDir, 'beans')) }).toStrictEqual({
    exit: 'SIGKILL',
    published: false,
  });

  const stage = readdirSync(filesDir, { withFileTypes: true }).find(
    (entry) =>
      entry.isDirectory() &&
      entry.name.startsWith(RESTORE_STAGE_PREFIX) &&
      entry.name !== '.restoring-user',
  );

  invariant(stage !== undefined, 'the killed restore left its attachment stage');

  const staged = readFileSync(join(filesDir, stage.name, 'beans'), 'utf8');

  const ended = await row.run(ctx, filesDir);

  expect({
    staged,
    ended,
    files: readdirSync(filesDir).toSorted(),
    note: readFileSync(join(filesDir, '.restoring-!note'), 'utf8'),
    user: readFileSync(join(kept, 'notes'), 'utf8'),
  }).toStrictEqual({
    staged: 'a picture of the beans',
    ended: row.result,
    files: [...row.files],
    note: 'a planting date',
    user: 'a list of seeds',
  });
});

test.each([
  { step: 'restoreCopy', isRestored: false, cleansAtStartup: true },
  { step: 'writeMissingFiles', isRestored: false, cleansAtStartup: false },
  { step: 'moveStore', isRestored: true, cleansAtStartup: true },
] as const)(
  'it opens a whole store after a restore that was killed right after $step, and a rerun restores the backup',
  async (row) => {
    const ctx = setupTest();
    const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

    const original = await ctx.start(1000);
    const kept = await ctx.writeNote(original, 'buy seed');

    await original.stop();
    await ctx.backup('saved', ctx.dataPath, filesDir);

    const live = await ctx.start(2000);

    await ctx.forget(live, kept);
    await live.stop();

    const exit = await ctx.killRestore(row.step, 'saved', filesDir);

    const left = ctx.readLeftovers();

    const after = await ctx.start(3000, { isUpgradeCopied: row.cleansAtStartup });

    const afterStartup = ctx.readLeftovers();

    const holds = await after.readHolds();
    const isForgotten = await ctx.readIsErased(after, kept);

    await after.stop();

    const ended = await ctx.restore('saved', openWriterLock, filesDir);
    const rerun = await ctx.start(4000);

    expect({
      exit,
      left,
      afterStartup,
      isRestored: holds.includes('kernel.restored'),
      isForgotten,
      ended,
      isStillForgotten: await ctx.readIsErased(rerun, kept),
      rerunHolds: await rerun.readHolds(),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      exit: 'SIGKILL',
      left: [expect.stringMatching(/^nixie\.db\.restoring-\w+$/u)],
      afterStartup: row.cleansAtStartup ? [] : left,
      isRestored: row.isRestored,
      isForgotten: !row.isRestored,
      ended: 'held',
      isStillForgotten: false,
      rerunHolds: ['kernel.restored'],
      leftovers: [],
    });
  },
);
