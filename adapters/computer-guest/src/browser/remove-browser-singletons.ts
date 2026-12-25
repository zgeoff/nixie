import { removeStaleFiles } from '../desktop/remove-stale-files.ts';
import { buildBrowserSingletonPaths } from './build-browser-singleton-paths.ts';

// Clears the links that a browser which ended without closing left in its profile folder.
export async function removeBrowserSingletons(profile: string): Promise<void> {
  await removeStaleFiles(buildBrowserSingletonPaths(profile));
}
