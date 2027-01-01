import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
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
import { basename, dirname, join } from 'node:path';
import type { BackupFilesReport } from '@heynixie/contract/host';
import { seedLostKeyCheck } from '@heynixie/events/test-utils';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createFilesCheck } from '../checks/create-files-check.ts';
import type { KeptFile } from '../files-folder/list-missing-files.ts';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { openBusyReader } from '../test-utils/open-busy-reader.ts';
import { openLockHolder } from '../test-utils/open-lock-holder.ts';
import { seedIncompatibleRevision } from '../test-utils/seed-incompatible-revision.ts';
import { seedLostCopyKey } from '../test-utils/seed-lost-copy-key.ts';
import { BARN_ROOT_KEY, startBarnHost } from '../test-utils/start-barn-host.ts';
import type { BarnPlan } from '../test-utils/start-barn-host.ts';
import { writeDamagedPage } from '../test-utils/write-damaged-page.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_STAGE_PREFIX } from './constants.ts';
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

  writeFileSync(join(folder, 'root.key'), BARN_ROOT_KEY);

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

  const backup = async (
    to: string,
    source = dataPath,
    filesDir: string | null = null,
    kept: readonly KeptFile[] = [],
  ) => {
    const opened = await openSqliteStore(source, { log: () => {} });

    invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

    try {
      return await writeBackup(opened.store, {
        folder: join(folder, to),
        dataPath: source,
        filesDir,
        listKeptFiles: () => Promise.resolve(kept),
        clock,
        ids,
      });
    } finally {
      await opened.store.close();
    }
  };

  const buildRequest = (from: string, filesDir: string | null): BackupRestoreRequest => ({
    features: [],
    from: join(folder, from),
    dataPath,
    filesDir,
    rootKeyPath: join(folder, 'root.key'),
    listKeptFiles: () => Promise.resolve([]),
    isConfirmed: true,
    warn: (line) => {
      lines.push(line);
    },
    log: () => {},
    clock,
  });

  // Restores, and keeps the refusal after the warnings, as the command prints them. Gives how it ended.
  const restore = async (request: BackupRestoreRequest, steps: RestoreSteps) => {
    const restored = await restoreBackup(request, steps);

    if (restored.kind === 'refused') {
      lines.push(`refused ${restored.reason}: ${restored.detail}`);

      return 'refused';
    }

    return 'restored';
  };

  return {
    dataPath,
    lines,
    start,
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
      listKeptFiles: BackupRestoreRequest['listKeptFiles'] = () => Promise.resolve([]),
    ) =>
      restore({ ...buildRequest(from, filesDir), listKeptFiles }, { ...RESTORE_STEPS, openLock }),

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
    killRestore: async (
      step: string,
      from: string,
      filesDir: string,
      kept: readonly KeptFile[] = [],
    ) => {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, '../test-utils/run-restore-child.ts'),
          JSON.stringify({
            from: join(folder, from),
            dataPath,
            filesDir,
            rootKeyPath: join(folder, 'root.key'),
            inventory: kept,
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
    stopRestore: async (
      point: StopPoint,
      from: string,
      filesDir: string | null = null,
      kept: readonly KeptFile[] = [],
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

      const restoring = restore(
        {
          ...buildRequest(from, filesDir),
          listKeptFiles: () => Promise.resolve(kept),
        },
        {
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
            const incomplete = await RESTORE_STEPS.writeMissingFiles(...args);

            stopAt('added-files');

            return incomplete;
          },
          moveStore: (joined, storePath) => {
            stopAt('moving');

            RESTORE_STEPS.moveStore(joined, storePath);

            stopAt('moved');
          },
        },
      );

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
    readFilesAtRest: () =>
      readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .toSorted()
        .map((path) => [path, Bun.hash(readFileSync(path))]),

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

    // Puts another program's database at the data path, in the mode that keeps a write-ahead log.
    writeOtherLoggedDatabase: () => {
      rmSync(dataPath);

      const other = new Database(dataPath);

      other.run('pragma journal_mode = wal');
      other.run('create table tools (name text)');
      other.close();
    },

    // Puts another program's database at the data path, as a kill part way through a write leaves it.
    writeOtherKilledDatabase: () => {
      const running = join(folder, 'other.db');

      const other = new Database(running);

      other.run('create table tools (name blob)');

      for (let tool = 0; tool < 100; tool += 1) {
        other.run('insert into tools values (zeroblob(3000))');
      }

      // With few pages in memory, SQLite writes some to the file before the commit.
      other.run('pragma cache_size = 2');
      other.run('begin immediate');
      other.run('update tools set name = randomblob(3000)');

      copyFileSync(running, dataPath);
      copyFileSync(`${running}-journal`, `${dataPath}-journal`);

      other.run('rollback');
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

    // Leaves a backup's two marks as earlier releases wrote them. The first of those kept no count of
    // the keys.
    makeEarlier: (name: string, marks: 'counted' | 'uncounted') => {
      for (const file of [COPY_FILES.data, COPY_FILES.apart]) {
        const copy = new Database(join(folder, name, file));

        if (marks === 'uncounted') {
          copy.run(`alter table ${COPY_MARK_TABLE} drop column apart_rows`);
        }

        copy.run(`alter table ${COPY_MARK_TABLE} add column seq integer not null default 1`);

        copy.run(
          `alter table ${COPY_MARK_TABLE} add column lines text not null default '[{"lineID":"line-1","fromSeq":0}]'`,
        );

        copy.close();
      }
    },

    // Takes the key of one note's event out of a backup's keys.
    removeKey: (name: string) => {
      seedLostCopyKey(join(folder, name), 'barn.noted');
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
    ended: 'restored',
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
  }).toStrictEqual({ before: false, ended: 'restored', gone: true, kept: false });
});

test('it uses the backup keys across an upgrade and migrates the restored data', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget({ after: { sheds: 1 } });
  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000, { sheds: 1 });

  expect({
    ended,
    gone: await ctx.readIsErased(restored, notes.gone),
    kept: await ctx.readIsErased(restored, notes.kept),
    holds: await restored.readHolds(),
  }).toStrictEqual({
    ended: 'restored',
    gone: false,
    kept: false,
    holds: ['kernel.restored'],
  });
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
    ended: 'restored',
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

test('it removes a log left beside the data path, so it never replays into the restored store', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.removeStore();
  ctx.writeLeftLog();

  const ended = await ctx.restore('saved');

  expect({ ended, logs: ctx.readLogs() }).toStrictEqual({ ended: 'restored', logs: [] });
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
    ended: 'restored',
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
    ended: 'restored',
    mode: 0o600,
  });
});

test.each(['nixie.db', 'new.db'])(
  'it refuses an incompatible backup before restoring any file to %s',
  async (name) => {
    const ctx = setupTest();
    const folder = dirname(ctx.dataPath);
    const source = ctx.writeFilesFolder('source', { lamp: 'a paper lamp' });
    const destination = ctx.writeFilesFolder('attachments', { book: 'a green cover' });
    const kept = [{ name: 'lamp', sealedBytes: 12, mediaType: 'image/png', uploadedAtMs: 1000 }];

    const original = await ctx.start(1000);

    await original.stop();
    await ctx.backup('saved', ctx.dataPath, source, kept);

    {
      using db = new Database(join(folder, 'saved', COPY_FILES.data));

      seedIncompatibleRevision(db);
    }

    ctx.removeFile('nixie.db-lock');

    const before = ctx.readFilesAtRest();

    const ended = await restoreBackup({
      ...ctx.buildRequest('saved', destination),
      dataPath: join(folder, name),
      listKeptFiles: () => Promise.resolve(kept),
    });

    expect({ ended, files: ctx.readFilesAtRest() }).toStrictEqual({
      ended: {
        kind: 'refused',
        reason: 'store-unreadable',
        detail: expect.stringMatching(/release .*copy/u),
      },
      files: before,
    });
  },
);

test('it leaves an incompatible destination intact when the backup is current', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  {
    using db = new Database(ctx.dataPath);

    seedIncompatibleRevision(db);
  }

  const before = ctx.readDataFile();

  const ended = await restoreBackup(ctx.buildRequest('saved', null));

  expect({ ended, unchanged: ctx.readDataFile().equals(before) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: 'store-unreadable',
      detail: expect.stringMatching(/release .*copy/u),
    },
    unchanged: true,
  });
});

test.each(['root.key', 'saved/nixie.db', 'saved/keys.db'])(
  'it keeps %s intact when the destination links to it',
  async (target) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    ctx.moveFolder('nixie.db', 'working.db');
    ctx.linkFolder('nixie.db', target);

    const before = ctx.readDataFile();
    const files = ctx.readFiles('saved');

    const restored = await restoreBackup(ctx.buildRequest('saved', null));

    expect({
      restored,
      unchanged: ctx.readDataFile().equals(before),
      backup: ctx.readFiles('saved'),
    }).toStrictEqual({
      restored: {
        kind: 'refused',
        reason: 'restore-failed',
        detail: expect.stringContaining('separate'),
      },
      unchanged: true,
      backup: files,
    });
  },
);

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

  expect(ended).toBe('restored');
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

test.each([
  { name: 'at the old staging path', subfolder: '' },
  { name: 'inside the old staging path', subfolder: 'kept-files' },
])('it preserves the configured files folder $name through a symlink', async (row) => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const stage = 'nixie.db.restoring-a1B2c3';
  const kept = join(stage, row.subfolder);

  ctx.writeFilesFolder(kept, { attachment: 'a picture of the beans' });
  ctx.linkFolder('files-alias', kept);

  const filesDir = join(dirname(ctx.dataPath), 'files-alias');

  const ended = await ctx.restore('saved', openWriterLock, filesDir, () => Promise.resolve([]));

  expect({ ended, attachment: readFileSync(join(filesDir, 'attachment'), 'utf8') }).toStrictEqual({
    ended: 'restored',
    attachment: 'a picture of the beans',
  });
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
      startup: () => ctx.start(3000, { clearsStages: true, filesDir: alias }),
      retry: () => ctx.restore('saved', openWriterLock, alias),
    };

    await clean[when]();

    expect(readFileSync(backup).equals(before)).toBe(true);
  },
);

test.each([{ point: 'joined' }, { point: 'joining' }] as const)(
  'it clears the directory of a restore stopped at $point once the live store starts',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();
    await ctx.stopRestore(row.point, 'saved');

    const left = ctx.readLeftovers();

    const started = await ctx.start(3000, { clearsStages: true });

    expect({ left, after: ctx.readLeftovers(), holds: await started.readHolds() }).toStrictEqual({
      left: [expect.stringMatching(/^nixie\.db\.restoring-\w+$/u)],
      after: [],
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
      ended: 'restored',
      gone: false,
      rerunHolds: ['kernel.restored'],
      leftovers: [],
    });
  },
);

test('it leaves the old store whole when stopped after adding the files and before the swap, and a rerun restores the backup and replaces no file', async () => {
  const ctx = setupTest();

  const kept = [
    { name: 'c4d2f9e1-file', sealedBytes: 19, mediaType: 'image/png', uploadedAtMs: 1000 },
  ];

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
    'c4d2f9e1-file': 'a recording of rain',
  });

  const original = await ctx.start(1000);

  await ctx.writeNote(original, 'buy seed');
  await original.stop();
  await ctx.backup('saved', ctx.dataPath, filesDir, kept);

  const live = await ctx.start(2000);
  const late = await ctx.writeNote(live, 'mend the fence');

  await live.stop();

  ctx.removeFile(join('kept-files', 'c4d2f9e1-file'));

  ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'the live picture of the beans',
    'e9f0a2b4-file': 'a picture taken since',
  });

  const stopped = await ctx.stopRestore('added-files', 'saved', filesDir, kept);

  const filesAfterStop = ctx.readTexts('kept-files');

  const after = await ctx.start(3000);
  const holdsAfterStop = await after.readHolds();
  const isLateErased = await ctx.readIsErased(after, late);

  await after.stop();

  const ended = await ctx.restore('saved', openWriterLock, filesDir, () => Promise.resolve(kept));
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
    ended: 'restored',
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
          `^refused backup-damaged: the ${row.file} in .*saved is damaged: .+; nothing was restored, and the store at .* stays as it was\\. Restore another backup$`,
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
        new RegExp(`^refused backup-damaged: the ${row.file} in .*saved is damaged: `, 'u'),
      ),
      hasStore: false,
      leftovers: [],
    });
  },
);

test.each<{ state: string; text: string; missing: BackupFilesReport['missing'] }>([
  { state: 'whole', text: 'a picture', missing: [] },
  {
    state: 'cut short',
    text: 'a pic',
    missing: [{ fileID: 'beans', mediaType: 'image/png', uploadedAtMs: 1000 }],
  },
])(
  'it restores a backup that lacks an attachment, and leaves the $state one at the destination',
  async (row) => {
    const ctx = setupTest();

    const source = ctx.writeFilesFolder('source-files', {
      beans: 'a picture',
      rain: 'a recording',
    });

    const destination = ctx.writeFilesFolder('kept-files', { beans: row.text });

    const kept = [
      { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
      { name: 'rain', sealedBytes: 11, mediaType: 'audio/wav', uploadedAtMs: 2000 },
    ];

    await ctx.writeBackupThenForget();
    await ctx.backup('incomplete', ctx.dataPath, source, kept);

    ctx.removeFile(join('incomplete', 'files', 'beans'));

    const ended = await restoreBackup({
      ...ctx.buildRequest('incomplete', destination),
      listKeptFiles: () => Promise.resolve(kept),
    });

    expect({ ended, destination: ctx.readTexts('kept-files') }).toStrictEqual({
      ended: { kind: 'restored', files: { kept: 2, missing: row.missing } },
      destination: { beans: row.text, rain: 'a recording' },
    });
  },
);

test("it keeps the store when it may not look up the backup's attachments", async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture' });
  const destination = ctx.writeFilesFolder('kept-files', {});
  const kept = [{ name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 }];

  await ctx.writeBackupThenForget();
  await ctx.backup('complete', ctx.dataPath, source, kept);

  const backupFiles = join(dirname(ctx.dataPath), 'complete', 'files');

  chmodSync(backupFiles, 0o400);

  const before = ctx.readDataFile();

  const ended = await restoreBackup({
    ...ctx.buildRequest('complete', destination),
    listKeptFiles: () => Promise.resolve(kept),
  });

  chmodSync(backupFiles, 0o700);

  expect({ ended, storeKept: ctx.readDataFile().equals(before) }).toStrictEqual({
    ended: {
      kind: 'refused',
      reason: expect.any(String),
      detail: expect.stringContaining('permission denied'),
    },
    storeKept: true,
  });
});

test('it refuses the wrong root key before recovering the live log or clearing a cut restore', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const live = await ctx.start(3000);

  await ctx.stopWhileMovingLog(live);

  writeFileSync(join(dirname(ctx.dataPath), 'root.key'), new Uint8Array(32));

  ctx.writeFilesFolder('nixie.db.restoring-k9hJ40', { 'nixie.db': 'a cut restore' });

  const before = ctx.readDataFile();
  const log = `${ctx.dataPath}-wal`;
  const logBefore = readFileSync(log);

  const ended = await ctx.restore('saved');

  expect({
    ended,
    reason: ctx.lines.at(-1),
    databaseKept: ctx.readDataFile().equals(before),
    logKept: readFileSync(log).equals(logBefore),
    stages: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    reason: expect.stringMatching(/^refused key: .*root key saved with this backup/u),
    databaseKept: true,
    logKept: true,
    stages: ['nixie.db.restoring-k9hJ40'],
  });
});

test.each([
  {
    problem: 'missing',
    replace: (path: string) => {
      rmSync(path);
    },
    detail: /put the 32-byte root key/u,
  },
  {
    problem: 'unreadable',
    replace: (path: string) => {
      rmSync(path);
      mkdirSync(path);
    },
    detail: /put the 32-byte root key/u,
  },
  {
    problem: 'the wrong length',
    replace: (path: string) => {
      writeFileSync(path, new Uint8Array(31));
    },
    detail: /must hold exactly 32/u,
  },
])('it keeps the store when the configured root key is $problem', async (row) => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  row.replace(join(dirname(ctx.dataPath), 'root.key'));

  const before = ctx.readDataFile();

  const ended = await restoreBackup(ctx.buildRequest('saved', null));

  expect({ ended, databaseKept: ctx.readDataFile().equals(before) }).toStrictEqual({
    ended: { kind: 'refused', reason: 'key', detail: expect.stringMatching(row.detail) },
    databaseKept: true,
  });
});

test('it restores only the files kept by the snapshot and preserves other files at the destination', async () => {
  const ctx = setupTest();
  const destination = ctx.writeFilesFolder('kept-files', { pending: 'a completed upload' });

  await ctx.writeBackupThenForget();

  ctx.writeFilesFolder('saved/files', { beans: 'a picture', draft: 'a recording' });

  const ended = await ctx.restore('saved', openWriterLock, destination, () =>
    Promise.resolve([
      { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]),
  );

  expect({
    ended,
    destination: ctx.readTexts('kept-files'),
    backup: ctx.readTexts('saved/files'),
  }).toStrictEqual({
    ended: 'restored',
    destination: { beans: 'a picture', pending: 'a completed upload' },
    backup: { beans: 'a picture', draft: 'a recording' },
  });
});

test('it restores an inline backup with no configured root key', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();
  const ended = await restoreBackup({ ...ctx.buildRequest('saved', null), rootKeyPath: null });
  const restored = await ctx.start(3000);

  expect({ ended, isForgotten: await ctx.readIsErased(restored, notes.gone) }).toStrictEqual({
    ended: { kind: 'restored', files: { kept: 0, missing: [] } },
    isForgotten: false,
  });
});

test('it restores a valid backup over a store that lost its key check', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();
  const live = await ctx.start(3000);

  await seedLostKeyCheck(live.store);

  await live.stop();

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(4000);

  expect({
    ended,
    forgotten: await ctx.readIsErased(restored, notes.gone),
    holds: await restored.readHolds(),
  }).toStrictEqual({ ended: 'restored', forgotten: false, holds: ['kernel.restored'] });
});

test.each([COPY_FILES.data, COPY_FILES.apart])(
  'it refuses a backup whose %s has a separate log and leaves both copies untouched',
  async (name) => {
    const ctx = setupTest();

    await ctx.writeBackupThenForget();

    const folder = join(dirname(ctx.dataPath), 'saved');
    const log = join(folder, `${name}-wal`);

    writeFileSync(log, 'unfinished copy');

    const before = ctx.readDataFile();
    const files = ctx.readFiles('saved');

    const ended = await ctx.restore('saved');

    expect({
      ended,
      reason: ctx.lines.at(-1),
      databaseKept: ctx.readDataFile().equals(before),
      backup: ctx.readFiles('saved'),
      log: readFileSync(log, 'utf8'),
    }).toStrictEqual({
      ended: 'refused',
      reason: expect.stringMatching(/^refused backup-unreadable: .*log/u),
      databaseKept: true,
      backup: files,
      log: 'unfinished copy',
    });
  },
);

test('it restores a closed backup without writing inside its read-only folder', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const folder = join(dirname(ctx.dataPath), 'saved');

  for (const name of [COPY_FILES.data, COPY_FILES.apart]) {
    using db = new Database(join(folder, name));

    db.run('pragma journal_mode = wal');
  }

  const files = ctx.readFiles('saved');

  chmodSync(folder, 0o500);

  try {
    const ended = await ctx.restore('saved');

    expect({ ended, files: ctx.readFiles('saved') }).toStrictEqual({ ended: 'restored', files });
  } finally {
    chmodSync(folder, 0o700);
  }
});

test('it restores with a root key reached through a mounted symlink', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  const request = ctx.buildRequest('saved', null);
  const rootKeyPath = join(dirname(ctx.dataPath), 'mounted.key');

  symlinkSync('root.key', rootKeyPath);

  const ended = await restoreBackup({ ...request, rootKeyPath });

  expect(ended).toStrictEqual({ kind: 'restored', files: { kept: 0, missing: [] } });
});

test.each([true, false])(
  'it keeps the store when the backup lacks a key check, configured key: %s',
  async (hasKey) => {
    const ctx = setupTest();
    const source = join(dirname(ctx.dataPath), 'before.db');

    const original = await ctx.start(1000, { path: source });

    await seedLostKeyCheck(original.store);

    await original.stop();
    await ctx.backup('saved', source);

    const live = await ctx.start(2000);

    await ctx.writeNote(live, 'buy seed');
    await live.stop();

    const before = ctx.readDataFile();
    const request = ctx.buildRequest('saved', null);

    const ended = await restoreBackup({
      ...request,
      rootKeyPath: hasKey ? request.rootKeyPath : null,
    });

    expect({ ended, databaseKept: ctx.readDataFile().equals(before) }).toStrictEqual({
      ended: {
        kind: 'refused',
        reason: 'key',
        detail: expect.stringContaining('root key check'),
      },
      databaseKept: true,
    });
  },
);

test('it refuses a different attachment of the right size while file health reports it present', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture', rain: 'a recording' });
  const destination = ctx.writeFilesFolder('kept-files', { beans: 'a drawing' });

  const kept = [
    { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    { name: 'rain', sealedBytes: 11, mediaType: 'audio/wav', uploadedAtMs: 1000 },
  ];

  const health = createFilesCheck({
    filesDir: destination,
    listKept: () =>
      Promise.resolve([
        { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
      ]),
  });

  await ctx.writeBackupThenForget();
  await ctx.backup('complete', ctx.dataPath, source, kept);

  const live = await ctx.start(3000);

  await ctx.stopWhileMovingLog(live);

  const before = ctx.readDataFile();
  const log = `${ctx.dataPath}-wal`;
  const logBefore = readFileSync(log);

  const fileHealth = await health.check(new AbortController().signal);

  const ended = await ctx.restore('complete', openWriterLock, destination, () =>
    Promise.resolve(kept),
  );

  expect({
    fileHealth,
    ended,
    reason: ctx.lines.at(-1),
    storeKept: ctx.readDataFile().equals(before),
    logKept: existsSync(log) && readFileSync(log).equals(logBefore),
    destination: ctx.readTexts('kept-files'),
    backup: ctx.readTexts(join('complete', 'files')),
  }).toStrictEqual({
    fileHealth: { isReady: true },
    ended: 'refused',
    reason: expect.stringMatching(
      /^refused files-missing: .*beans.*Keep both copies.*verify the backup/u,
    ),
    storeKept: true,
    logKept: true,
    destination: { beans: 'a drawing' },
    backup: { beans: 'a picture', rain: 'a recording' },
  });
});

test('it keeps the root key when an interrupted attachment path points to it', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture' });
  const destination = ctx.writeFilesFolder('kept-files', {});
  const key = join(dirname(ctx.dataPath), 'root.key');
  const kept = [{ name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 }];

  await ctx.writeBackupThenForget();
  await ctx.backup('complete', ctx.dataPath, source, kept);

  symlinkSync(key, join(destination, 'beans.partial'));

  const before = readFileSync(key);

  const ended = await ctx.restore('complete', openWriterLock, destination, () =>
    Promise.resolve(kept),
  );

  expect({ ended, keyKept: readFileSync(key).equals(before) }).toStrictEqual({
    ended: 'refused',
    keyKept: true,
  });
});

test('it refuses a restore while a directory occupies a required attachment path', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture' });
  const occupied = ctx.writeFilesFolder('kept-files/beans', { note: 'keep this directory' });

  await ctx.writeBackupThenForget();

  await ctx.backup('complete', ctx.dataPath, source, [
    { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
  ]);

  const before = ctx.readDataFile();

  const ended = await ctx.restore('complete', openWriterLock, dirname(occupied), () =>
    Promise.resolve([
      { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]),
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

test('it refuses a backup whose files folder links to the destination', async () => {
  const ctx = setupTest();
  const destination = ctx.writeFilesFolder('kept-files', { beans: 'a picture already kept' });

  const original = await ctx.start(1000);

  await original.stop();
  await ctx.backup('saved');

  ctx.linkFolder(join('saved', 'files'), 'kept-files');

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved', openWriterLock, destination, () =>
    Promise.resolve([
      { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]),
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

  await ctx.backup('000000000041', ctx.dataPath, filesDir, [
    { name: 'b7e3c1a0-file', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
  ]);

  ctx.makeEarlier('000000000041', 'uncounted');
  ctx.writeFilesFolder('000000000041', { 'manifest.json': '{"format":1,"set":41}', complete: '' });
  ctx.removeStore();
  ctx.removeFile(join('kept-files', 'b7e3c1a0-file'));

  const ended = await ctx.restore('000000000041', openWriterLock, filesDir, () =>
    Promise.resolve([
      { name: 'b7e3c1a0-file', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    ]),
  );

  const restored = await ctx.start(2000);

  expect({
    ended,
    isErased: await ctx.readIsErased(restored, kept),
    files: ctx.readTexts('kept-files'),
    set: ctx.readFiles('000000000041'),
  }).toStrictEqual({
    ended: 'restored',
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

test.each(['counted', 'uncounted'] as const)(
  'it restores a backup of an earlier release with %s keys',
  async (marks) => {
    const ctx = setupTest();

    const notes = await ctx.writeBackupThenForget();

    ctx.makeEarlier('saved', marks);

    const ended = await ctx.restore('saved');
    const restored = await ctx.start(3000);

    expect({
      ended,
      erased: await ctx.readIsErased(restored, notes.gone),
      holds: await restored.readHolds(),
    }).toStrictEqual({
      ended: 'restored',
      erased: false,
      holds: ['kernel.restored'],
    });
  },
);

test('it refuses keys from a different uncounted backup', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();
  await ctx.backup('later');

  ctx.makeEarlier('saved', 'uncounted');
  ctx.makeEarlier('later', 'uncounted');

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

test.each([
  {
    problem: 'has an impossible schema format',
    damage: (path: string) => {
      const bytes = readFileSync(path);

      bytes.writeUInt32BE(9, 44);

      writeFileSync(path, bytes);
    },
  },
  {
    problem: 'holds no database',
    damage: (path: string) => {
      writeFileSync(path, 'these bytes are not a database file, only plain text');
    },
  },
  {
    problem: 'lost its last pages',
    damage: (path: string) => {
      truncateSync(path, statSync(path).size - 5000);
    },
  },
])('it moves a store that $problem aside, says where, and restores the backup', async (row) => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  row.damage(ctx.dataPath);

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  const aside = `${ctx.dataPath}.damaged-5000`;

  const restored = await ctx.start(3000);

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: readFileSync(aside).equals(before),
    isErased: await ctx.readIsErased(restored, notes.gone),
  }).toStrictEqual({
    ended: 'restored',
    line: expect.stringMatching(
      /^the store at .*nixie\.db was damaged \(.+\), so the restore moved it to .*nixie\.db\.damaged-5000\. It can still hold your keys: once you no longer need it, delete it and any -wal and -shm file/u,
    ),
    isKept: true,
    isErased: false,
  });
});

test('it moves a damaged store aside and lists the attachment that the backup lacks', async () => {
  const ctx = setupTest();

  const source = ctx.writeFilesFolder('source-files', {
    beans: 'a picture',
    rain: 'a recording',
  });

  const destination = ctx.writeFilesFolder('kept-files', {});

  const kept = [
    { name: 'beans', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
    { name: 'rain', sealedBytes: 11, mediaType: 'audio/wav', uploadedAtMs: 2000 },
  ];

  await ctx.writeBackupThenForget();
  await ctx.backup('incomplete', ctx.dataPath, source, kept);

  ctx.removeFile(join('incomplete', 'files', 'beans'));

  writeFileSync(ctx.dataPath, 'these bytes are not a database file, only plain text');

  const ended = await restoreBackup({
    ...ctx.buildRequest('incomplete', destination),
    listKeptFiles: () => Promise.resolve(kept),
  });

  expect({
    ended,
    aside: readFileSync(`${ctx.dataPath}.damaged-5000`, 'utf8'),
    destination: ctx.readTexts('kept-files'),
  }).toStrictEqual({
    ended: {
      kind: 'restored',
      files: {
        kept: 2,
        missing: [{ fileID: 'beans', mediaType: 'image/png', uploadedAtMs: 1000 }],
      },
    },
    aside: 'these bytes are not a database file, only plain text',
    destination: { rain: 'a recording' },
  });
});

test('it leaves a damaged store in place when the backup is refused', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  writeFileSync(ctx.dataPath, 'these bytes are not a database file, only plain text');
  writeFileSync(join(dirname(ctx.dataPath), 'root.key'), new Uint8Array(32));

  const ended = await ctx.restore('saved');

  expect({ ended, store: ctx.readDataFile().toString() }).toStrictEqual({
    ended: 'refused',
    store: 'these bytes are not a database file, only plain text',
  });
});

test('it keeps the link at the data path when it moves the damaged store aside', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  writeFileSync(ctx.dataPath, 'these bytes are not a database file, only plain text');

  ctx.moveFolder('nixie.db', 'elsewhere.db');
  ctx.linkFolder('nixie.db', 'elsewhere.db');

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  const aside = join(dirname(ctx.dataPath), 'elsewhere.db.damaged-5000');

  expect({
    ended,
    isLink: lstatSync(ctx.dataPath).isSymbolicLink(),
    hasAside: existsSync(aside),
    holds: await restored.readHolds(),
  }).toStrictEqual({
    ended: 'restored',
    isLink: true,
    hasAside: true,
    holds: ['kernel.restored'],
  });
});

test('it restores over a store with a damaged page', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  ctx.damage('nixie.db', 'events_log');

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({ ended, isErased: await ctx.readIsErased(restored, notes.gone) }).toStrictEqual({
    ended: 'restored',
    isErased: false,
  });
});

test('it restores over a store in place that has bytes after its last page', async () => {
  const ctx = setupTest();

  const notes = await ctx.writeBackupThenForget();

  ctx.addPage('nixie.db');

  const ended = await ctx.restore('saved');
  const restored = await ctx.start(3000);

  expect({ ended, isErased: await ctx.readIsErased(restored, notes.gone) }).toStrictEqual({
    ended: 'restored',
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
    ended: 'restored',
    isErased: false,
  });
});

test('it refuses to replace a database that is no nixie store, and leaves it as it was', async () => {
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
      /^refused store-unreadable: .* holds no events_log or events_keys table, so it may be another program's database; /u,
    ),
    isKept: true,
    logs: [],
  });
});

test("it leaves no log beside another program's database that it refuses to replace", async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.writeOtherLoggedDatabase();

  const ended = await ctx.restore('saved');

  expect({ ended, logs: ctx.readLogs() }).toStrictEqual({ ended: 'refused', logs: [] });
});

test("it refuses to replace another program's database that a kill left part way through a write", async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  ctx.writeOtherKilledDatabase();

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved');

  expect({
    ended,
    isKept: ctx.readDataFile().equals(before),
    hasJournal: existsSync(`${ctx.dataPath}-journal`),
  }).toStrictEqual({ ended: 'refused', isKept: true, hasJournal: true });
});

test('it puts a damaged store back when the last step fails', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  writeFileSync(ctx.dataPath, 'these bytes are not a database file, only plain text');

  const ended = await ctx.restoreWith('saved', {
    moveStore: (from, to) => {
      renameSync(from, join(to, 'no-folder', 'nixie.db'));
    },
  });

  expect({
    ended,
    hasStore: existsSync(ctx.dataPath),
    hasAside: existsSync(`${ctx.dataPath}.damaged-5000`),
  }).toStrictEqual({ ended: 'refused', hasStore: true, hasAside: false });
});

test('it says why a file of the backup could not be copied, keeps the store and leaves nothing behind', async () => {
  const ctx = setupTest();

  const original = await ctx.start(1000);

  await original.stop();

  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  const kept = [
    { name: 'b7e3c1a0-file', sealedBytes: 9, mediaType: 'image/png', uploadedAtMs: 1000 },
  ];

  await ctx.backup('saved', ctx.dataPath, filesDir, kept);

  ctx.removeFile(join('kept-files', 'b7e3c1a0-file'));

  chmodSync(filesDir, 0o500);

  const before = ctx.readDataFile();

  const ended = await ctx.restore('saved', openWriterLock, filesDir, () => Promise.resolve(kept));

  expect({
    ended,
    line: ctx.lines.at(-1),
    isKept: ctx.readDataFile().equals(before),
    leftovers: ctx.readLeftovers(),
  }).toStrictEqual({
    ended: 'refused',
    line: expect.stringMatching(
      /^refused restore-failed: EACCES: permission denied, .*; the store at .*nixie\.db stays as it was\. Put that right, then run the restore again$/u,
    ),
    isKept: true,
    leftovers: [],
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
    line: expect.stringMatching(/^refused /u),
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
      /^refused restore-failed: ENOTDIR: .*; the store at .* stays as it was\. Put that right/u,
    ),
    isKept: true,
    leftovers: [],
  });
});

test('it says that there is no store when a restore onto an empty host fails', async () => {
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
    line: expect.stringMatching(/^refused restore-failed: .*; there is no store at .*\. /u),
    hasStore: false,
  });
});

test('it counts as restored when only the clean-up after the swap fails', async () => {
  const ctx = setupTest();

  await ctx.writeBackupThenForget();

  let staging = '';

  const ended = await ctx.restoreWith('saved', {
    moveStore: (from, to) => {
      renameSync(from, to);

      staging = dirname(from);

      // An empty stage can still be removed through its parent.
      mkdirSync(join(staging, 'left-behind'));
      chmodSync(staging, 0o500);
    },
  });

  chmodSync(staging, 0o700);

  expect({ ended, stages: ctx.readLeftovers() }).toStrictEqual({
    ended: 'restored',
    stages: [basename(staging)],
  });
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
      /^refused restore-failed: EACCES: permission denied, .*; the store at .* stays as it was\. Put that right/u,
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

test('it writes over the half-made attachment of a killed copy when the restore runs again', async () => {
  const ctx = setupTest();
  const source = ctx.writeFilesFolder('source-files', { beans: 'a picture of the beans' });
  const filesDir = ctx.writeFilesFolder('kept-files', {});

  const original = await ctx.start(1000);

  await original.stop();

  const inventory = [
    { name: 'beans', sealedBytes: 22, mediaType: 'image/png', uploadedAtMs: 1000 },
  ];

  await ctx.backup('saved', ctx.dataPath, source, inventory);

  const exit = await ctx.killRestore('copyAttachment', 'saved', filesDir, inventory);

  const cut = ctx.readTexts('kept-files');

  const ended = await ctx.restore('saved', openWriterLock, filesDir, () =>
    Promise.resolve(inventory),
  );

  expect({ exit, cut, ended, files: ctx.readTexts('kept-files') }).toStrictEqual({
    exit: 'SIGKILL',
    cut: { 'beans.partial': 'a picture of the beans' },
    ended: 'restored',
    files: { beans: 'a picture of the beans' },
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

    const after = await ctx.start(3000, { clearsStages: row.cleansAtStartup });

    const afterStartup = ctx.readLeftovers();

    const holds = await after.readHolds();
    const isForgotten = await ctx.readIsErased(after, kept);

    await after.stop();

    const ended = await ctx.restore('saved', openWriterLock, filesDir, () => Promise.resolve([]));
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
      ended: 'restored',
      isStillForgotten: false,
      rerunHolds: ['kernel.restored'],
      leftovers: [],
    });
  },
);
