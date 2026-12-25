import { PACKAGE_LIMITS } from '@heynixie/screen-page';
import { isValidPath } from '../project/is-valid-path.ts';

// Whether nixie keeps a package with these files, whose bytes add up to this many.
export function isWithinPackageLimits(paths: readonly string[], bytes: number): boolean {
  return (
    new Set(paths).size === paths.length &&
    paths.length <= PACKAGE_LIMITS.files &&
    paths.every((path) => path.length <= PACKAGE_LIMITS.pathChars && isValidPath(path)) &&
    bytes <= PACKAGE_LIMITS.bytes
  );
}
