import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { PackageFile } from '@heynixie/screen-page';
import { isWithinPackageLimits, parsePackageSpec } from '@heynixie/screens/import';
import type { OpenedPackage, PackageRead, V1Package } from './types.ts';

// The files of each package, from the folder where v1 kept them. v1 has no hash of a file, so nixie
// takes a package only when its paths and its size are the ones that v1 recorded.
export async function readV1Packages(
  sourceDir: string,
  packages: readonly V1Package[],
): Promise<OpenedPackage[]> {
  const opened: OpenedPackage[] = [];

  for (const found of packages) {
    const isTaken =
      parsePackageSpec(found.spec) !== null && isWithinPackageLimits(found.paths, found.bytes);

    const read: PackageRead = isTaken
      ? await readPackage(join(sourceDir, 'device-packages', found.spec), found)
      : { kind: 'differs' };

    opened.push({ ...found, ...read });
  }

  return opened;
}

async function readPackage(folder: string, found: V1Package): Promise<PackageRead> {
  try {
    const root = await realpath(folder);

    let bytes = 0;

    // The sizes come first, so a folder that grew is never read into memory.
    for (const path of found.paths) {
      const file = join(root, path);

      const real = await realpath(file);
      const entry = await lstat(file);

      // A link could lead out of the folder.
      if (real !== file || !entry.isFile()) {
        return { kind: 'differs' };
      }

      bytes += entry.size;
    }

    if (bytes !== found.bytes) {
      return { kind: 'differs' };
    }

    const files: PackageFile[] = [];

    for (const path of found.paths) {
      const content = await readFile(join(root, path));

      files.push({ path, bytes: new Uint8Array(content) });
    }

    return { kind: 'read', files };
  } catch (error) {
    // The file system gives each of its refusals a code.
    if (error instanceof Error && 'code' in error) {
      return { kind: 'missing' };
    }

    throw error;
  }
}
