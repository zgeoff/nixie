import { relative } from 'node:path';

// Whether a path is the folder or lies under it, for two real paths.
export function isInside(path: string, folder: string): boolean {
  const way = relative(folder, path);

  return way !== '..' && !way.startsWith('../');
}
