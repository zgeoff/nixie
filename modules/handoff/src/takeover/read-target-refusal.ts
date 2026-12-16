import { stat } from 'node:fs/promises';
import { probeDataFiles } from '../check/probe-data-files';
import { withDataFiles } from '../check/with-data-files';
import { readHandoffTarget } from '../record/read-handoff-target';
import type { Refused } from '../types';

// A committed handoff is final, so a takeover into a folder that holds one refuses without reading
// the source again. Any other folder at that path is someone else's.
export async function readTargetRefusal(
  dataDir: string,
): Promise<Refused<'already-handed-off' | 'target-exists'> | null> {
  if (!(await probeExists(dataDir))) {
    return null;
  }

  const hasFiles = await probeDataFiles(dataDir);

  const target = hasFiles
    ? await withDataFiles(dataDir, (reader) => readHandoffTarget(reader.db))
    : null;

  const isCommitted = target !== null;

  return isCommitted
    ? {
        kind: 'refused',
        code: 'already-handed-off',
        reason: `the working copy ${dataDir} already holds a committed handoff`,
      }
    : {
        kind: 'refused',
        code: 'target-exists',
        reason: `${dataDir} exists and holds no committed handoff; choose a new path`,
      };
}

async function probeExists(path: string): Promise<boolean> {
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
