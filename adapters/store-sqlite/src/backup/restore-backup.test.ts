import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { formatSetName } from '@heynixie/backup-set';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { copyStore } from '../staging/copy-store.ts';
import { openBusyReader } from '../test-utils/open-busy-reader.ts';
import { openLockHolder } from '../test-utils/open-lock-holder.ts';
import { startBarnHost } from '../test-utils/start-barn-host.ts';
import type { BarnPlan } from '../test-utils/start-barn-host.ts';
import { writeDamagedPage } from '../test-utils/write-damaged-page.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { readEveryByte } from './read-every-byte.ts';
import { readWayBack } from './read-way-back.ts';
import { RESTORE_STEPS, restoreBackup } from './restore-backup.ts';
import type { BackupRestoreRequest, RestoreSteps } from './types.ts';
import { writeBackup } from './write-backup.ts';

type Barn = Awaited<ReturnType<typeof startBarnHost>>;

// Where a restore stops: after the join beside the data path, the backup's files
// or the sets of the backup job, then on either side of the restored store's move into place.
type StopPoint = 'joined' | 'added-files' | 'cleared-sets' | 'moving' | 'moved';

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
        backupDir: null,
        rootKeyPath: join(folder, 'root.key'),
        clock,
        ids,
      });
    } finally {
      await opened.store.close();
    }
  };

  const buildRequest = (
    from: string,
    filesDir: string | null,
    backupDir: string | null = null,
  ): BackupRestoreRequest => ({
    from: join(folder, from),
    dataPath,
    filesDir,
    backupDir,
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
    ) => restore(buildRequest(from, filesDir), { ...RESTORE_STEPS, openLock }),

    // Restores with some steps in place of the real ones.
    restoreWith: (from: string, steps: Partial<RestoreSteps>) =>
      restore(buildRequest(from, null), { ...RESTORE_STEPS, ...steps }),

    // Restores with a short wait for a store that another program locks.
    restoreImpatiently: (from: string) =>
      restore(buildRequest(from, null), {
        ...RESTORE_STEPS,
        openStore: (path, options) => openSqliteStore(path, { ...options, busyTimeoutMs: 20 }),
      }),

    // Restores with a folder that nixie shares with the backup job.
    restoreShared: (
      from: string,
      backupDir: string,
      steps: RestoreSteps = RESTORE_STEPS,
      filesDir: string | null = null,
    ) => restore(buildRequest(from, filesDir, backupDir), steps),

    // Restores in a process of its own that is killed right after the step, and gives the signal that
    // ended it.
    killRestore: async (step: string, from: string, filesDir: string, backupDir: string) => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, '../test-utils/run-restore-child.ts'),
          JSON.stringify({
            from: join(folder, from),
            dataPath,
            filesDir,
            backupDir,
            rootKeyPath: join(folder, 'root.key'),
            step,
          }),
        ],
        { stdout: 'inherit', stderr: 'inherit' },
      );

      await child.exited;

      return child.signalCode;
    },

    // The shared folder with two sets that wait for the job, and what else nixie and the job keep there.
    writeSharedFolder: () => {
      const shared = join(folder, 'shared');

      for (const set of [41, 42]) {
        const path = join(shared, formatSetName(set));

        mkdirSync(path, { recursive: true });

        for (const name of ['manifest.json', 'nixie.db', 'keys.db', 'complete']) {
          writeFileSync(join(path, name), 'staged by the store that is replaced');
        }
      }

      writeFileSync(join(shared, 'floor.json'), '{"format":1,"set":41}');

      return shared;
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
    stopRestore: async (
      point: StopPoint,
      from: string,
      filesDir: string | null = null,
      backupDir: string | null = null,
    ) => {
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

      const restoring = restore(buildRequest(from, filesDir, backupDir), {
        ...RESTORE_STEPS,
        restoreCopy: async (request) => {
          const joined = await RESTORE_STEPS.restoreCopy(request);

          stopAt('joined');

          return joined;
        },
        writeMissingFiles: async (backupFiles, to) => {
          await RESTORE_STEPS.writeMissingFiles(backupFiles, to);

          stopAt('added-files');
        },
        removeSets: async (sharedDir) => {
          await RESTORE_STEPS.removeSets(sharedDir);

          stopAt('cleared-sets');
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
        .filter((name) => ['.restore-keys', '.restoring'].some((part) => name.includes(part)))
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

    // Copies the running store as nixie does for the backup job.
    stage: (barn: Barn, to: string) =>
      copyStore(barn.store, { folder: join(folder, to), clock, ids }),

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
        data.run(`alter table ${COPY_MARK_TABLE} drop column paired`);
      } finally {
        data.close();
      }

      rmSync(join(folder, name, COPY_FILES.apart));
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

    // What a restore killed inside its join leaves: the joined store before its rename, and its log.
    writeLeftJoin: () => {
      for (const suffix of ['', '-wal', '-shm']) {
        writeFileSync(`${dataPath}.restoring.partial${suffix}`, 'a joined store cut short');
      }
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

test('it restores an earlier upgrade copy held with only the keys its store still has', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });
  const gone = await ctx.writeNote(original, 'the gate code');
  const kept = await ctx.writeNote(original, 'buy seed');

  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await ctx.forget(upgraded, gone);
  await upgraded.stop();

  const copy = ctx.readUpgradeCopyName();

  ctx.writeEarlierCopy(copy);

  const ended = await ctx.restore(copy);
  const restored = await ctx.start(3000);

  expect({
    ended,
    gone: await ctx.readIsErased(restored, gone),
    kept: await ctx.readIsErased(restored, kept),
    leftKeys: existsSync(`${ctx.dataPath}.restore-keys`),
  }).toStrictEqual({ ended: 'held', gone: true, kept: false, leftKeys: false });
});

test('it asks for a complete backup when an earlier upgrade copy needs keys from a damaged store', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await upgraded.stop();

  const copy = ctx.readUpgradeCopyName();

  ctx.writeEarlierCopy(copy);

  writeFileSync(ctx.dataPath, 'damaged store');

  const ended = await ctx.restore(copy);

  expect({ ended, line: ctx.lines.at(-1), store: ctx.readDataFile().toString() }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused store-unreadable: .*\. This upgrade copy needs keys from the damaged store\. Keep the damaged store and restore a complete backup with its own keys to a separate data path\.$/u,
    ),
    store: 'damaged store',
  });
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

test('it refuses to use keys from another store for an earlier upgrade copy', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  const upgraded = await ctx.start(2000, { isUpgradeCopied: true, sheds: 1 });

  await upgraded.stop();

  const copy = ctx.readUpgradeCopyName();

  ctx.writeEarlierCopy(copy);
  ctx.removeStore();

  const other = await ctx.start(3000);

  await ctx.writeNote(other, 'other store');
  await other.stop();

  const ended = await ctx.restore(copy);

  expect(ended).toBe('refused');
  expect(ctx.lines.at(-1)).toStartWith('refused apart-other-line:');
  expect(existsSync(`${ctx.dataPath}.restore-keys`)).toBe(false);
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

  const copiedAtSeq = await original.readHeadSeq();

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
  const lastForgetSeq = await restored.readLastForgetSeq();

  await restored.capability.act('kernel.resume', {});

  await waitFor(async () => {
    const sends = await restored.readSends();

    expect(sends).toStrictEqual(['unknown']);
  });

  expect({
    questions,
    asked: await restored.readQuestions(),
    posted,
    isPastCopy: lastForgetSeq > copiedAtSeq,
  }).toStrictEqual({ questions: [], asked: ['unknown-send'], posted: [], isPastCopy: false });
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

test('#readWayBack names the copy when the older release meets the store that a failed upgrade migrated', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await ctx.writeNote(original, 'buy seed');
  await original.stop();

  await expect(ctx.startUnreadable(2000, 1)).rejects.toThrow('no usable words');

  const wayBack = await ctx.readWayBack('newer-store');

  expect(wayBack).toStartWith('The store was upgraded before this. To go back, run nixie restore');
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
        /^warning: there is no store at .*anything you forgot after the backup can come back$/u,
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
      /^refused store-unreadable: .*; to restore, move the store aside first with every file whose path starts with .*nixie\.db, such as .*nixie\.db-wal, and anything you forgot after the backup can come back$/u,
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

test('it removes the joined database a killed restore left at the next good start', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget({ before: { isUpgradeCopied: true } });
  await ctx.stopRestore('joined', 'saved');

  const left = ctx.readLeftovers();

  await ctx.start(3000, { isUpgradeCopied: true });

  expect({ left, after: ctx.readLeftovers() }).toStrictEqual({
    left: ['nixie.db.restoring'],
    after: [],
  });
});

test('it removes the joined store a restore killed inside its join left, with its log, at the next good start', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000, { isUpgradeCopied: true });

  await original.stop();

  ctx.writeLeftJoin();

  const left = ctx.readLeftovers();

  await ctx.start(2000, { isUpgradeCopied: true });

  expect({ left, after: ctx.readLeftovers() }).toStrictEqual({
    left: [
      'nixie.db.restoring.partial',
      'nixie.db.restoring.partial-shm',
      'nixie.db.restoring.partial-wal',
    ],
    after: [],
  });
});

test.each([
  {
    point: 'joined',
    leftovers: ['nixie.db.restoring'],
    restored: false,
  },
  { point: 'moving', leftovers: ['nixie.db.restoring'], restored: false },
  { point: 'moved', leftovers: [], restored: true },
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
      left: [...row.leftovers],
      isRestored: row.restored,
      kept: false,
      ended: 'held',
      gone: false,
      rerunHolds: ['kernel.restored'],
      leftovers: [],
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
    leftovers: [],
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
    const shared = ctx.writeSharedFolder();

    const notes = await ctx.writeBackupThenForget();

    ctx.damage(join('saved', row.file), row.damaged);

    const before = ctx.readDataFile();

    const ended = await ctx.restoreShared('saved', shared);

    const isKept = ctx.readDataFile().equals(before);

    const live = await ctx.start(3000);

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept,
      isNoteErased: await ctx.readIsErased(live, notes.kept),
      holds: await live.readHolds(),
      sets: ctx.readFiles('shared'),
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
      sets: ['000000000041', '000000000042', 'floor.json', 'job.lock'],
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
    const shared = ctx.writeSharedFolder();

    await ctx.writeBackupThenForget();

    ctx.cutFile(join('saved', row.file), row.cutBytes);

    const before = ctx.readDataFile();

    const ended = await ctx.restoreShared('saved', shared);

    expect({
      ended,
      line: ctx.lines.at(-1),
      isKept: ctx.readDataFile().equals(before),
      sets: ctx.readFiles('shared'),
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
      sets: ['000000000041', '000000000042', 'floor.json', 'job.lock'],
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

test('it restores a copy that was staged for the backup job', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);
  const kept = await ctx.writeNote(original, 'buy seed');

  await ctx.stage(original, 'staged');
  await original.stop();

  ctx.removeStore();

  const ended = await ctx.restore('staged');
  const restored = await ctx.start(2000);

  expect({ ended, isErased: await ctx.readIsErased(restored, kept) }).toStrictEqual({
    ended: 'held',
    isErased: false,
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
      /move the store aside first with the link at .*nixie\.db and every file whose path starts with .*elsewhere\.db, such as .*elsewhere\.db-wal, and/u,
    ),
  });
});

test('it says that the backups for the job may be gone when the last step fails', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  await ctx.writeBackupThenForget();

  const before = ctx.readDataFile();

  const ended = await ctx.restoreShared('saved', shared, {
    ...RESTORE_STEPS,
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
      /^refused restore-failed: .*: ENOTDIR: .*; the store there stays as it was, and the backups that waited in .*shared for the backup job may be gone\. Put that right/u,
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

test('it clears the sets that wait for the backup job, and keeps the floor', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreShared('saved', shared);

  expect({ ended, files: ctx.readFiles('shared') }).toStrictEqual({
    ended: 'held',
    files: ['floor.json', 'job.lock'],
  });
});

test('it names each set it will clear before it changes anything', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  await ctx.writeBackupThenForget();
  await ctx.restoreShared('saved', shared);

  expect(ctx.lines).toContain(
    `warning: the restore removes 000000000041, 000000000042 from ${shared}, with all that is in them; move out any that you want to keep`,
  );
});

test('it makes a backup folder that is missing, and restores', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreShared('saved', join(ctx.dataPath, '..', 'shared'));

  expect({ ended, files: ctx.readFiles('shared') }).toStrictEqual({
    ended: 'held',
    files: ['job.lock'],
  });
});

test('it refuses while the backup job holds its lock, and changes nothing', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  await ctx.writeBackupThenForget();

  const before = ctx.readDataFile();

  const held = await withFileLock(join(shared, 'job.lock'), () =>
    ctx.restoreShared('saved', shared),
  );

  expect({
    held,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    files: ctx.readFiles('shared'),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    held: { kind: 'ran', value: 'refused' },
    line: expect.stringMatching(/^refused job-running: the backup job works in .*shared; /u),
    isKept: true,
    files: ['000000000041', '000000000042', 'floor.json', 'job.lock'],
    leftovers: [],
  });
});

test('it restores past a lock file that no job holds', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  await ctx.writeBackupThenForget();

  writeFileSync(join(shared, 'job.lock'), 'left by a job that was killed');

  const ended = await ctx.restoreShared('saved', shared);

  expect(ended).toBe('held');
});

test('it holds the lock of the backup job until the restored store is in place', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();
  const probes: Promise<string>[] = [];

  await ctx.writeBackupThenForget();

  await ctx.restoreShared('saved', shared, {
    ...RESTORE_STEPS,
    moveStore: (from, to) => {
      const probe = withFileLock(join(shared, 'job.lock'), () => Promise.resolve());

      probes.push(probe.then((result) => result.kind));
      RESTORE_STEPS.moveStore(from, to);
    },
  });

  const kinds = await Promise.all(probes);

  expect(kinds).toStrictEqual(['busy']);
});

test('it leaves the old store whole and no set when stopped after clearing the sets, and a rerun restores the backup', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  const notes = await ctx.writeBackupThenForget();
  const stopped = await ctx.stopRestore('cleared-sets', 'saved', null, shared);

  const files = ctx.readFiles('shared');

  const after = await ctx.start(3000);
  const holds = await after.readHolds();

  await after.stop();

  const ended = await ctx.restoreShared('saved', shared);
  const rerun = await ctx.start(4000);

  expect({
    stopped,
    files,
    holds,
    ended,
    gone: await ctx.readIsErased(rerun, notes.gone),
    rerunHolds: await rerun.readHolds(),
  }).toStrictEqual({
    stopped: { status: 'rejected', reason: new Error('the restore stopped at cleared-sets') },
    files: ['floor.json', 'job.lock'],
    holds: [],
    ended: 'held',
    gone: false,
    rerunHolds: ['kernel.restored'],
  });
});

test('it refuses a backup in the folder whose sets it would clear, and keeps that backup', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('shared/000000000043');

  const ended = await ctx.restoreShared('shared/000000000043', shared);

  expect({
    ended,
    line: ctx.lines.at(-1),
    files: ctx.readFiles('shared/000000000043'),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(/^refused backup-in-shared-folder: .* copy the folder out of it/u),
    files: ['keys.db', 'nixie.db'],
  });
});

test('it refuses a backup folder that is a file', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreShared('saved', ctx.dataPath);

  expect({ ended, line: ctx.lines.at(-1) }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(/^refused backup-dir-not-folder: NIXIE_BACKUP_DIR names /u),
  });
});

test('it refuses when the backup folder holds the root key, before it warns or changes anything', async () => {
  const ctx = setupTest();
  const shared = ctx.writeSharedFolder();

  linkSync(join(ctx.dataPath, '..', 'root.key'), join(shared, 'spare.key'));

  await ctx.writeBackupThenForget();

  const ended = await ctx.restoreShared('saved', shared);

  expect({ ended, lines: ctx.lines, leftovers: ctx.readLeftovers() }).toStrictEqual({
    ended: 'refused',
    lines: [expect.stringMatching(/^refused root-key-in-folder: NIXIE_BACKUP_DIR is /u)],
    leftovers: [],
  });
});

test.each([
  { step: 'restoreCopy', sets: 2, isRestored: false },
  { step: 'writeMissingFiles', sets: 2, isRestored: false },
  { step: 'removeSets', sets: 0, isRestored: false },
  { step: 'moveStore', sets: 0, isRestored: true },
] as const)(
  'it opens a whole store after a restore that was killed right after $step, and a rerun restores the backup',
  async (row) => {
    const ctx = setupTest();
    const shared = ctx.writeSharedFolder();
    const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

    const original = await ctx.start(1000);
    const kept = await ctx.writeNote(original, 'buy seed');

    await original.stop();
    await ctx.backup('saved', ctx.dataPath, filesDir);

    const live = await ctx.start(2000);

    await ctx.forget(live, kept);
    await live.stop();

    const exit = await ctx.killRestore(row.step, 'saved', filesDir, shared);

    const sets = ctx.readFiles('shared').filter((name) => /^\d+$/u.test(name));

    const after = await ctx.start(3000);
    const holds = await after.readHolds();
    const isForgotten = await ctx.readIsErased(after, kept);

    await after.stop();

    const ended = await ctx.restoreShared('saved', shared, RESTORE_STEPS, filesDir);
    const rerun = await ctx.start(4000);

    expect({
      exit,
      sets: sets.length,
      isRestored: holds.includes('kernel.restored'),
      isForgotten,
      ended,
      isStillForgotten: await ctx.readIsErased(rerun, kept),
      rerunHolds: await rerun.readHolds(),
      leftovers: ctx.readLeftovers(),
    }).toStrictEqual({
      exit: 'SIGKILL',
      sets: row.sets,
      isRestored: row.isRestored,
      isForgotten: !row.isRestored,
      ended: 'held',
      isStillForgotten: false,
      rerunHolds: ['kernel.restored'],
      leftovers: [],
    });
  },
);
