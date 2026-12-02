import type { DesktopProcess } from './build-desktop-processes';
import type { StaleFileLocations } from './build-stale-file-paths';
import { removeDesktopStaleFiles } from './remove-desktop-stale-files';
import type { Desktop } from './start-desktop';
import { startDesktop } from './start-desktop';

export interface FreshDesktopOptions {
  readonly locations: StaleFileLocations;
  readonly processes: readonly DesktopProcess[];
  readonly onDisplayExit: () => void;

  // starts the desktop once the files of the last guest are gone
  readonly start?: typeof startDesktop;
}

// Clears what a guest that a sleep or a time limit ended left of its desktop, and then starts the
// desktop, because the display and the VNC server refuse to start over those files.
export async function startFreshDesktop(options: FreshDesktopOptions): Promise<Desktop> {
  await removeDesktopStaleFiles(options.locations);

  const start = options.start ?? startDesktop;

  return start(options.processes, options.onDisplayExit);
}
