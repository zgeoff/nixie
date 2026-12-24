import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

// The path with every symlink resolved, through the nearest folder that exists.
export function resolveRealPath(path: string): string {
  const whole = resolve(path);

  return existsSync(whole)
    ? realpathSync(whole)
    : join(resolveRealPath(dirname(whole)), basename(whole));
}
