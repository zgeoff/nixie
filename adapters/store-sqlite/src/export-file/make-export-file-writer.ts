import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { match } from 'ts-pattern';
import { isInside } from '../backup/is-inside.ts';
import { readStoreNames } from '../backup/read-store-names.ts';
import { resolveRealPath } from '../backup/resolve-real-path.ts';
import { writeExportFile } from './write-export-file.ts';
import type { ExportFileRequest, ExportFileResult } from './write-export-file.ts';

export interface ExportPlaces {
  readonly dataPath: string;

  // The configured web folder, even while the listener is off.
  readonly webDir: string | null;

  // The folder the files' bytes live in, or null when they live in the store.
  readonly filesDir: string | null;
}

interface ExportFileRefusal {
  readonly reason: 'not-absolute' | 'path-exists' | 'no-parent' | 'path-reserved' | 'unwritable';
  readonly detail: string;
}

type ExportWritten =
  | Extract<ExportFileResult, { readonly kind: 'written' }>
  | { readonly kind: 'refused'; readonly refusal: ExportFileRefusal };

// Makes the writer of an export's file for the store at dataPath. It refuses a path that isn't
// absolute, one that nixie keeps for itself, and one in a folder whose files leave this machine.
// A test passes a stand-in for writeFile to see what reaches it.
export function makeExportFileWriter(
  places: ExportPlaces,
  writeFile: (file: ExportFileRequest) => Promise<ExportFileResult> = writeExportFile,
): (file: ExportFileRequest) => Promise<ExportWritten> {
  return async (file) => {
    const target = readTarget(file.path, places);

    if (target.kind === 'refused') {
      return target;
    }

    const written = await writeFile({ ...file, path: target.realPath });

    return match(written)
      .returnType<ExportWritten>()
      .with({ kind: 'written' }, (whole) => whole)
      .with({ kind: 'path-exists' }, (taken) => ({
        kind: 'refused',
        refusal: { reason: 'path-exists', detail: formatTaken(target.realPath, taken.path) },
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

type ExportTarget =
  | { readonly kind: 'refused'; readonly refusal: ExportFileRefusal }

  // The path that was checked, with no link left in its folder, so the file goes where the checks
  // looked.
  | { readonly kind: 'allowed'; readonly realPath: string };

function readTarget(path: string, places: ExportPlaces): ExportTarget {
  if (resolve(path) !== path) {
    return {
      kind: 'refused',
      refusal: {
        reason: 'not-absolute',
        detail: `${path} is not an absolute path; name the file by its absolute path`,
      },
    };
  }

  const folder = dirname(path);

  if (!existsSync(folder)) {
    return {
      kind: 'refused',
      refusal: {
        reason: 'no-parent',
        detail: `${folder} does not exist; make it first, or name a file in a folder that does`,
      },
    };
  }

  const realPath = join(realpathSync(folder), basename(path));
  const webDir = places.webDir;

  if (webDir !== null && existsSync(webDir) && isInside(realPath, realpathSync(webDir))) {
    return {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is in ${webDir}, which nixie can serve with no sign-in. Name a file outside it`,
      },
    };
  }

  const filesDir = places.filesDir;

  if (filesDir !== null && isInside(realPath, resolveRealPath(filesDir))) {
    return {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is in ${filesDir}, the files folder, which a backup job sends to storage whole, so your log would go there in clear text. Name a file outside it`,
      },
    };
  }

  if (isReservedPath(realPath, readStoreNames(places.dataPath))) {
    return {
      kind: 'refused',
      refusal: {
        reason: 'path-reserved',
        detail: `${path} is a name nixie keeps for itself; name another file`,
      },
    };
  }

  return { kind: 'allowed', realPath };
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
