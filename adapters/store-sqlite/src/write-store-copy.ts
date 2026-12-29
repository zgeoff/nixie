import { Database } from 'bun:sqlite';
import {
  chmodSync,
  closeSync,
  existsSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import type { CopyMark, CopyRequest, Store } from '@heynixie/storage';
import { UPGRADE_COPY_COLUMN, UPGRADE_STAGE_MARK } from './backup/constants.ts';
import { formatStageIdentity } from './backup/format-stage-identity.ts';
import { writeFolderFlushed } from './files-folder/write-folder-flushed.ts';

export interface StoreCopyRequest extends Pick<
  CopyRequest,
  'copyID' | 'takenAtMs' | 'apart' | 'seqFrom' | 'lineID'
> {
  // A folder that doesn't exist yet. It appears only once both files are whole.
  readonly folder: string;
  readonly isUpgradeCopy?: boolean;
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
    if (request.isUpgradeCopy === true) {
      const identity = formatStageIdentity(
        lstatSync(partial, { bigint: true }),
        realpathSync(partial),
      );

      writeFileSync(join(partial, UPGRADE_STAGE_MARK), identity, { flag: 'wx', flush: true });
    }

    return await writeCopyFiles(store, request, partial);
  } catch (error) {
    rmSync(partial, { recursive: true, force: true });
    throw error;
  }
}

export const COPY_FILES = { data: 'nixie.db', apart: 'keys.db' } as const;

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

  if (request.isUpgradeCopy === true) {
    const keys = new Database(apartPath);

    try {
      keys.run(
        `alter table ${COPY_MARK_TABLE} add column ${UPGRADE_COPY_COLUMN} integer not null default 1`,
      );
    } finally {
      keys.close();
    }
  }

  renameSync(partial, request.folder);

  if (request.isUpgradeCopy === true) {
    await writeFolderFlushed(dirname(request.folder));

    rmSync(join(request.folder, UPGRADE_STAGE_MARK));
  }

  return mark;
}
