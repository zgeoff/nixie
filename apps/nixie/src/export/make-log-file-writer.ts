import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { ExportFile, ExportFileAnswer, ExportRefusal } from '@heynixie/log-export';
import type { readStoreNames, writeExportFile } from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';

export interface LogFilePlaces {
  readonly dataPath: string;

  // The configured web folder, even while the listener is off.
  readonly webDir: string | null;
}

// What the store's adapter gives an export: the writer of its file, and the names of the store.
export interface ExportAdapter {
  readonly writeFile: typeof writeExportFile;
  readonly readStoreNames: typeof readStoreNames;
}

// Makes the writer of the log's export for the store at dataPath, on the adapter's writer. It refuses
// each path the adapter can't judge: a relative one, a name nixie keeps beside the store, and one in
// the web folder, whose files nixie serves with no sign-in.
export function makeLogFileWriter(
  places: LogFilePlaces,
  adapter: ExportAdapter,
): (file: ExportFile) => Promise<ExportFileAnswer> {
  return async (file) => {
    const refusal = readPathRefusal(file.path, places, adapter);

    if (refusal !== null) {
      return { kind: 'refused', refusal };
    }

    const written = await adapter.writeFile(file);

    return match(written)
      .returnType<ExportFileAnswer>()
      .with({ kind: 'written' }, (whole) => whole)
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

function readPathRefusal(
  path: string,
  places: LogFilePlaces,
  adapter: ExportAdapter,
): ExportRefusal | null {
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
  const webDir = places.webDir;

  if (webDir !== null && existsSync(webDir) && isInside(realPath, realpathSync(webDir))) {
    return {
      reason: 'path-reserved',
      detail: `${path} is in ${webDir}, which nixie can serve with no sign-in. Name a file outside it`,
    };
  }

  if (isReservedPath(realPath, adapter.readStoreNames(places.dataPath))) {
    return {
      reason: 'path-reserved',
      detail: `${path} is a name nixie keeps for itself; name another file`,
    };
  }

  return null;
}

function isInside(path: string, folder: string): boolean {
  return path.startsWith(join(folder, sep));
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
