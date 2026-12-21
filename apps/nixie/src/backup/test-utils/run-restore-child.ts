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

// For the restore's kill tests: runs a confirmed restore that kills its own process at one point.
// copied-keys: once the live store's keys are copied. joined: once the restored store is joined
// beside the data path. swapped: once the restored store is in place, before the lock is released.
const [point, from, dataPath] = process.argv.slice(2);
const POINTS = ['copied-keys', 'joined', 'swapped'];

if (
  point === undefined ||
  from === undefined ||
  dataPath === undefined ||
  !POINTS.includes(point)
) {
  throw new Error('usage: run-restore-child.ts copied-keys|joined|swapped <from> <data path>');
}

function killAt(at: string): void {
  if (at === point) {
    process.kill(process.pid, 'SIGKILL');
  }
}

const code = await runRestore({
  from,
  dataPath,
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
});

process.stdout.write(`no kill during the restore: ${String(code)}\n`);
