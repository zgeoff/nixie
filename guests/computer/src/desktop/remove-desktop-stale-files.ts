import type { StaleFileLocations } from './build-stale-file-paths';
import { buildStaleFilePaths } from './build-stale-file-paths';
import { removeStaleFiles } from './remove-stale-files';

// Clears what a guest that a sleep or a time limit ended left of its desktop.
export async function removeDesktopStaleFiles(locations: StaleFileLocations): Promise<void> {
  await removeStaleFiles(buildStaleFilePaths(locations));
}
