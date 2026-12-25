import { join } from 'node:path';

export interface StaleFileLocations {
  readonly display: string;
  readonly vncSocketPath: string;
  readonly tmpFolder: string;
}

// The files that a guest's start-up creates outside the disk. A sleep keeps /run and /tmp, so the
// next guest of the same boot starts on what the last one left, and x11vnc and Xvfb refuse to.
export function buildStaleFilePaths(locations: StaleFileLocations): string[] {
  const displayNumber = locations.display.slice(1);

  return [
    locations.vncSocketPath,
    join(locations.tmpFolder, `.X${displayNumber}-lock`),
    join(locations.tmpFolder, '.X11-unix', `X${displayNumber}`),
  ];
}
