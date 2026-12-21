import { chmod, copyFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Copies each whole file of the files' folder into a new folder. A name that ends in .partial is a
// write the folder storage has not finished, and is left out. A file removed while the copy runs is
// one a forget removed, and is left out too.
export async function writeFilesCopy(from: string, to: string): Promise<void> {
  await mkdir(to, { mode: 0o700 });
  await chmod(to, 0o700);

  const entries = await readdir(from, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith('.partial')) {
      continue;
    }

    const copied = await writeFileCopy(join(from, entry.name), join(to, entry.name));

    if (copied === 'copied') {
      await chmod(join(to, entry.name), 0o600);
    }
  }
}

async function writeFileCopy(from: string, to: string): Promise<'copied' | 'gone'> {
  try {
    await copyFile(from, to);

    return 'copied';
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return 'gone';
    }

    throw error;
  }
}
