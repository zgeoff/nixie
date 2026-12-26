import { readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DiskFolders } from '../desktop/types.ts';

const MARKER_NAME = '.nixie-disk-used';

// Gives a function that answers true once for each disk. The marker is a file on the disk. A copy
// from another disk brings no marker, so a browser's profile or a file reads as used too.
export async function makeDiskMarker(folders: DiskFolders): Promise<() => Promise<boolean>> {
  const marker = join(folders.home, MARKER_NAME);

  const isMarked = await probePath(marker);
  const hasProfile = await probePath(join(folders.profile, 'Default'));
  const hasFiles = await probeFilled(folders.files);

  const state = { isNew: !isMarked && !hasProfile && !hasFiles };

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

async function probeFilled(folder: string): Promise<boolean> {
  try {
    const names = await readdir(folder);

    return names.length > 0;
  } catch {
    return false;
  }
}
