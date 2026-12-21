import { chmod, copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Copies each whole file of the files' folder into a new folder, but no .partial write, no file a
// forget removes while the copy runs, and never the root key file under any name or hard link,
// because a backup holds no root key.
export async function writeFilesCopy(from: string, to: string, rootKeyPath: string): Promise<void> {
  await mkdir(to, { mode: 0o700 });
  await chmod(to, 0o700);

  const rootKey = await readFileIdentity(rootKeyPath);
  const entries = await readdir(from, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith('.partial')) {
      continue;
    }

    const identity = await readFileIdentity(join(from, entry.name));

    if (identity === null || (identity.dev === rootKey?.dev && identity.ino === rootKey.ino)) {
      continue;
    }

    const copied = await writeFileCopy(join(from, entry.name), join(to, entry.name));

    if (copied === 'copied') {
      await chmod(join(to, entry.name), 0o600);
    }
  }
}

interface FileIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
}

// The device and inode that name one file through every path and hard link to it, or null when
// nothing is at the path.
async function readFileIdentity(path: string): Promise<FileIdentity | null> {
  try {
    const stats = await stat(path, { bigint: true });

    return { dev: stats.dev, ino: stats.ino };
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }

    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function writeFileCopy(from: string, to: string): Promise<'copied' | 'gone'> {
  try {
    await copyFile(from, to);

    return 'copied';
  } catch (error) {
    if (isMissing(error)) {
      return 'gone';
    }

    throw error;
  }
}
