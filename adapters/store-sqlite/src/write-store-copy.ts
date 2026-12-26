import {
  chmodSync,
  closeSync,
  existsSync,
  fchmodSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { CopyMark, CopyRequest, Store } from '@heynixie/storage';

export interface StoreCopyRequest extends Pick<
  CopyRequest,
  'copyID' | 'takenAtMs' | 'apart' | 'seqFrom' | 'lineID'
> {
  // A folder that doesn't exist yet. It appears only once both files are whole.
  readonly folder: string;
}

// Returns the mark that both files carry.
export async function writeStoreCopy(store: Store, request: StoreCopyRequest): Promise<CopyMark> {
  const partial = `${request.folder}.partial`;

  if (existsSync(request.folder) || existsSync(partial)) {
    throw new Error(`${request.folder} or its .partial folder exists; name a new folder`);
  }

  // Together the two files decrypt everything, so only the store's user may open them, whatever the
  // umask, which masks a mode given at creation. Each file starts empty at its mode before any data
  // goes in, which vacuum into and attach both accept.
  mkdirSync(partial, { mode: 0o700 });

  try {
    return await writeCopyFiles(store, request, partial);
  } catch (error) {
    rmSync(partial, { recursive: true, force: true });
    throw error;
  }
}

export const COPY_FILES = { data: SET_FILES.data, apart: SET_FILES.keys } as const;

// Writes both files into the .partial folder, then gives the folder its name.
async function writeCopyFiles(
  store: Store,
  request: StoreCopyRequest,
  partial: string,
): Promise<CopyMark> {
  chmodSync(partial, 0o700);

  const dataPath = join(partial, COPY_FILES.data);
  const apartPath = join(partial, COPY_FILES.apart);

  for (const path of [dataPath, apartPath]) {
    const file = openSync(path, 'wx', 0o600);

    fchmodSync(file, 0o600);
    closeSync(file);
  }

  const mark = await store.writeCopy({
    copyID: request.copyID,
    takenAtMs: request.takenAtMs,
    apart: request.apart,
    seqFrom: request.seqFrom,
    lineID: request.lineID,
    dataPath,
    apartPath,
  });

  renameSync(partial, request.folder);

  return mark;
}
