import { join, sep } from 'node:path';

// Whether a path is the folder or lies under it, for two real paths.
export function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(join(folder, sep));
}
