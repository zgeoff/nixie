import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { ExportFile, ExportFileAnswer, ExportRefusal } from '@heynixie/log-export';
import type { ExportFileRequest, ExportFileResult } from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';
import { readStoreNames } from '../backup/read-store-names.ts';

// Makes the writer of the log's export for the store at dataPath, on the adapter's writer. It refuses
// each path the adapter can't judge: a relative one, and a name nixie keeps beside the store.
export function makeLogFileWriter(
  dataPath: string,
  writeFile: (request: ExportFileRequest) => Promise<ExportFileResult>,
): (file: ExportFile) => Promise<ExportFileAnswer> {
  return async (file) => {
    const refusal = readPathRefusal(file.path, dataPath);

    if (refusal !== null) {
      return { kind: 'refused', refusal };
    }

    const written = await writeFile(file);

    return match(written)
      .returnType<ExportFileAnswer>()
      .with({ kind: 'written' }, () => ({ kind: 'written' }))
      .with({ kind: 'path-exists' }, (taken) => ({
        kind: 'refused',
        refusal: { reason: 'path-exists', detail: formatTaken(file.path, taken.path) },
      }))
      .with({ kind: 'unwritable' }, (unwritable) => ({
        kind: 'refused',
        refusal: {
          reason: 'unwritable',
          detail: `nixie can't write ${file.path}: ${unwritable.detail}; name a file in a folder that nixie can write, on a disk with room`,
        },
      }))
      .exhaustive();
  };
}

function readPathRefusal(path: string, dataPath: string): ExportRefusal | null {
  if (resolve(path) !== path) {
    return {
      reason: 'not-absolute',
      detail: `${path} is not an absolute path; name the file by its absolute path`,
    };
  }

  const folder = dirname(path);

  if (!existsSync(folder)) {
    return {
      reason: 'no-parent',
      detail: `${folder} does not exist; make it first, or name a file in a folder that does`,
    };
  }

  const realPath = join(realpathSync(folder), basename(path));

  if (isReservedPath(realPath, readStoreNames(dataPath))) {
    return {
      reason: 'path-reserved',
      detail: `${path} is a name nixie keeps for itself; name another file`,
    };
  }

  return null;
}

// SQLite would read a file at the first three as its own part of the store. The store's writer lock is
// a SQLite file too, with its own parts beside it. nixie keeps its own files under the store's name
// and a dot.
const STORE_SUFFIXES = ['-journal', '-wal', '-shm', '-lock', '.'];

function isReservedPath(path: string, storeNames: readonly string[]): boolean {
  return storeNames.some((store) =>
    STORE_SUFFIXES.some((suffix) => path.startsWith(`${store}${suffix}`)),
  );
}

function formatTaken(path: string, takenPath: string): string {
  return takenPath === path
    ? `${path} exists; name a new file`
    : `${takenPath} exists, which an export that was cut off can leave; delete it when no export is running, or name a new file`;
}
