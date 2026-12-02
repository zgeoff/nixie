import { display, vncSocketPath } from './constants';

// The files that a guest's start-up creates outside the disk. A sleep keeps /run and /tmp, so the
// next guest of the same boot starts on what the last one left, and x11vnc and Xvfb refuse to.
export function buildStaleFilePaths(): string[] {
  const displayNumber = display.slice(1);

  return [vncSocketPath, `/tmp/.X${displayNumber}-lock`, `/tmp/.X11-unix/X${displayNumber}`];
}
