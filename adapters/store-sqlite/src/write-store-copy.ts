import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { CopyRequest, Store } from '@heynixie/storage';

export const COPY_FILES = { data: 'nixie.db', apart: 'keys.db' } as const;

export interface StoreCopyRequest extends Pick<
  CopyRequest,
  'copyID' | 'takenAtMs' | 'apart' | 'seqFrom' | 'lineID'
> {
  // A folder that doesn't exist yet. It appears only once both files are whole.
  readonly folder: string;
}

export async function writeStoreCopy(store: Store, request: StoreCopyRequest): Promise<void> {
  const partial = `${request.folder}.partial`;

  if (existsSync(request.folder) || existsSync(partial)) {
    throw new Error(`${request.folder} or its .partial folder exists; name a new folder`);
  }

  mkdirSync(partial);

  await store.writeCopy({
    copyID: request.copyID,
    takenAtMs: request.takenAtMs,
    apart: request.apart,
    seqFrom: request.seqFrom,
    lineID: request.lineID,
    dataPath: join(partial, COPY_FILES.data),
    apartPath: join(partial, COPY_FILES.apart),
  });

  renameSync(partial, request.folder);
}
