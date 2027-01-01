import { constants, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RESTORE_STAGE_PREFIX } from '../backup/constants.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import type { HeldWriterLock, WriterLock } from '../open-writer-lock.ts';
import { COPY_FILES } from '../write-store-copy.ts';

// An immutable connection misses committed WAL pages. A normal read-only connection writes
// shared memory. Inspect a private copy under the writer lock when the store has one.
export async function readLoggedFile<Result>(
  path: string,
  held: HeldWriterLock | undefined,
  read: (copy: string) => Promise<Result>,
): Promise<Result | Exclude<WriterLock, { kind: 'held' }>> {
  const lockPath = `${path}-lock`;
  const guard = held === undefined && existsSync(lockPath) ? openWriterLock(path) : null;

  if (guard !== null && guard.kind !== 'held') {
    return guard;
  }

  try {
    // A stopped copy can lack the lock file. Create the folder before checking again, so
    // any start that wins the race from here on sees the folder in its cleanup pass.
    const probeWriterAppeared = () => held === undefined && guard === null && existsSync(lockPath);

    return await readCopy(path, probeWriterAppeared, read);
  } finally {
    guard?.release();
  }
}

async function readCopy<Result>(
  path: string,
  probeWriterAppeared: () => boolean,
  read: (copy: string) => Promise<Result>,
) {
  const folder = mkdtempSync(`${path}${RESTORE_STAGE_PREFIX}`);
  const locked = { kind: 'locked', path } as const;

  try {
    if (probeWriterAppeared()) {
      return locked;
    }

    const copy = join(folder, COPY_FILES.data);

    await copyFile(path, copy, constants.COPYFILE_FICLONE);
    await copyFile(`${path}-wal`, `${copy}-wal`, constants.COPYFILE_FICLONE);

    const checked = await read(copy);

    return probeWriterAppeared() ? locked : checked;
  } catch (error) {
    // A competing first start can remove this folder or checkpoint its log while we read.
    if (probeWriterAppeared()) {
      return locked;
    }

    throw error;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
