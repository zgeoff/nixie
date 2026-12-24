import { stat } from 'node:fs/promises';

export interface FileIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
}

// The device and inode that name one file through every path and hard link to it, or null when no
// file is at the path.
export async function readFileIdentity(path: string): Promise<FileIdentity | null> {
  try {
    const stats = await stat(path, { bigint: true });

    return stats.isFile() ? { dev: stats.dev, ino: stats.ino } : null;
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }

    throw error;
  }
}

// ENOTDIR is a path that goes on through a file.
function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}
