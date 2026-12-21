import { renameSync } from 'node:fs';
import {
  COPY_FILES,
  openSqliteStore,
  openWriterLock,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { systemIDs } from '../../start/system-ids.ts';
import { runRestore } from '../run-restore.ts';
import { writeMissingFiles } from '../write-missing-files.ts';

// For the restore's kill tests: runs a confirmed restore that kills its own process at one point.
const [point, from, dataPath, filesDir] = process.argv.slice(2);

// copied-keys: after the live keys' copy. joined: after the join beside the data path. added-files:
// after the backup's files go into the files folder. moving and moved: either side of the restored
// store's move into place. swapped: before the lock's release.
const POINTS = ['copied-keys', 'joined', 'added-files', 'moving', 'moved', 'swapped'];

if (
  point === undefined ||
  from === undefined ||
  dataPath === undefined ||
  !POINTS.includes(point)
) {
  throw new Error(
    'usage: run-restore-child.ts copied-keys|joined|added-files|moving|moved|swapped <from> <data path> [files folder]',
  );
}

function killAt(at: string): void {
  if (at === point) {
    process.kill(process.pid, 'SIGKILL');
  }
}

const code = await runRestore({
  from,
  dataPath,
  filesDir: filesDir ?? null,
  isConfirmed: true,
  print: () => {},
  clock: systemClock,
  ids: systemIDs,
  openLock: (path) => {
    const lock = openWriterLock(path);

    return lock.kind === 'held'
      ? {
          ...lock,
          release: () => {
            killAt('swapped');

            lock.release();
          },
        }
      : lock;
  },
  openStore: openSqliteStore,
  writeCopy: async (store, request) => {
    await writeStoreCopy(store, request);

    killAt('copied-keys');
  },
  restoreCopy: async (request) => {
    const joined = await restoreStoreCopy(request);

    killAt('joined');

    return joined;
  },
  copyFiles: COPY_FILES,
  writeMissingFiles: async (backupFiles, folder) => {
    await writeMissingFiles(backupFiles, folder);

    killAt('added-files');
  },
  moveStore: (restoring, storePath) => {
    killAt('moving');
    renameSync(restoring, storePath);
    killAt('moved');
  },
});

process.stdout.write(`no kill during the restore: ${String(code)}\n`);
