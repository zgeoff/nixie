import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MARKER_NAME = '.nixie-disk-used';

// Gives a function that answers true once for each disk. The marker is a file on the disk, and a
// home that already holds a browser's profile reads as used, such as one copied from another disk.
export async function makeDiskMarker(home: string): Promise<() => Promise<boolean>> {
  const marker = join(home, MARKER_NAME);

  const isMarked = await probePath(marker);
  const hasProfile = await probePath(join(home, 'profile', 'Default'));

  const state = { isNew: !isMarked && !hasProfile };

  return async () => {
    const isNew = state.isNew;

    state.isNew = false;

    if (isNew || !isMarked) {
      await writeFile(marker, '');
    }

    return isNew;
  };
}

async function probePath(path: string): Promise<boolean> {
  try {
    await stat(path);

    return true;
  } catch {
    return false;
  }
}
