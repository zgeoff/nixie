import { accessSync, constants, statSync, statfsSync } from 'node:fs';

export interface Volume {
  readonly freeBytes: number;

  // Whether SQLite writes its temporary journals to this volume too.
  readonly holdsJournals: boolean;
}

// Where SQLite writes its temporary journals when neither of its variables names a folder, in its order.
const FOLDERS = ['/var/tmp', '/usr/tmp', '/tmp'];

// What the volume that holds this folder has free, and whether SQLite's own files share it.
export function readVolume(folder: string): Volume {
  const volume = statfsSync(folder);

  const journals = [process.env['SQLITE_TMPDIR'], process.env['TMPDIR'], ...FOLDERS]
    .filter((candidate) => candidate !== undefined)
    .find((candidate) => probeIsUsable(candidate));

  return {
    freeBytes: volume.bavail * volume.bsize,
    holdsJournals: journals === undefined || statSync(journals).dev === statSync(folder).dev,
  };
}

// SQLite passes over a folder that it can't use, whatever is wrong with it.
function probeIsUsable(folder: string): boolean {
  try {
    accessSync(folder, constants.W_OK | constants.X_OK);

    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}
