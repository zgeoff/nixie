import { stat } from 'node:fs/promises';
import { getBackupMarkerPath, getDataFilePath, getRestoreMarkerPath } from '@heynixie/log/storage';
import { probeDataFiles } from '../check/probe-data-files';
import { dataFileNames } from '../constants';
import type { Refused } from '../types';

type SourceRefusalCode =
  | 'files-missing'
  | 'source-incomplete'
  | 'source-not-stopped'
  | 'source-restoring';

// Why a v1 folder is no clean stopped source, or null. The caller holds v1's writer lock.
export async function readSourceRefusal(
  sourceDir: string,
): Promise<Refused<SourceRefusalCode> | null> {
  if (!(await probeDataFiles(sourceDir))) {
    return {
      kind: 'refused',
      code: 'files-missing',
      reason: `the v1 data folder ${sourceDir} lacks nixie.db or keys.db`,
    };
  }

  const isUnfinishedBackup = await probeFile(getBackupMarkerPath(sourceDir));

  if (isUnfinishedBackup) {
    return {
      kind: 'refused',
      code: 'source-incomplete',
      reason: `${sourceDir} is a backup that v1 never finished writing; hand off the stopped v1 data folder`,
    };
  }

  const isRestoring = await probeFile(getRestoreMarkerPath(sourceDir));

  if (isRestoring) {
    return {
      kind: 'refused',
      code: 'source-restoring',
      reason: `${sourceDir} holds a restore that v1 has not finished; start v1 so it finishes the restore, stop it cleanly, then hand off`,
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

async function probeFile(path: string): Promise<boolean> {
  try {
    await stat(path);

    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }

    throw error;
  }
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
