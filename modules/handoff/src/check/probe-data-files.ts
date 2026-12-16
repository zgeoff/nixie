import { stat } from 'node:fs/promises';
import { getDataFilePath } from '@heynixie/log/storage';

// Both databases must already be there: v1's writer would create a missing key store empty, and
// every sealed record would then read as forgotten.
export async function probeDataFiles(dataDir: string): Promise<boolean> {
  const files = await Promise.all(
    (['nixie.db', 'keys.db'] as const).map((name) => probeFile(getDataFilePath(dataDir, name))),
  );

  return files.every(Boolean);
}

async function probeFile(path: string): Promise<boolean> {
  try {
    const stats = await stat(path);

    return stats.isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }

    throw error;
  }
}
