import { open, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Makes the staged folder durable, then moves it into place in one rename: a crash leaves either no
// working copy or a whole one.
export async function writeSyncedRename(
  stagingDir: string,
  names: readonly string[],
  dataDir: string,
): Promise<void> {
  for (const name of names) {
    await writeSync(join(stagingDir, name));
  }

  await writeSync(stagingDir);
  await rename(stagingDir, dataDir);
  await writeSync(dirname(dataDir));
}

async function writeSync(path: string): Promise<void> {
  const handle = await open(path, 'r');

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
