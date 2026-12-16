import { stat } from 'node:fs/promises';
import { getDataFilePath } from '@heynixie/log/storage';
import { probeDataFiles } from '../check/probe-data-files';
import { dataFileNames } from '../constants';
import type { Refused } from '../types';

// Why a v1 folder is no clean stopped source, or null. The caller holds v1's writer lock.
export async function readSourceRefusal(
  sourceDir: string,
): Promise<Refused<'files-missing' | 'source-not-stopped'> | null> {
  if (!(await probeDataFiles(sourceDir))) {
    return {
      kind: 'refused',
      code: 'files-missing',
      reason: `the v1 data folder ${sourceDir} lacks nixie.db or keys.db`,
    };
  }

  for (const name of dataFileNames) {
    const walBytes = await readWALSize(getDataFilePath(sourceDir, name));

    if (walBytes > 0) {
      return {
        kind: 'refused',
        code: 'source-not-stopped',
        reason: `${name} in ${sourceDir} has WAL pages v1 never saved, so v1 did not stop cleanly; start v1 and stop it cleanly first`,
      };
    }
  }

  return null;
}

async function readWALSize(databasePath: string): Promise<number> {
  try {
    const stats = await stat(`${databasePath}-wal`);

    return stats.size;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return 0;
    }

    throw error;
  }
}
