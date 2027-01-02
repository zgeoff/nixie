import { statfs } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import type { HealthCheck } from '@heynixie/kernel';

export interface DiskCheckOptions {
  // The files and folders nixie writes. One that doesn't exist yet counts for the folder it goes in.
  readonly paths: readonly string[];

  // How much of a volume is used, in percent, from which it counts as full.
  readonly fullPercent: number;
}

// The size of the volume that holds a path, and what is free of it, in blocks. It throws ENOENT for a
// path that doesn't exist yet.
export type ReadVolume = (
  path: string,
) => Promise<{ readonly blocks: number; readonly bavail: number }>;

// Tells you before a volume that nixie writes to is full, by the fullest one.
export function createDiskCheck(
  options: DiskCheckOptions,
  readVolume: ReadVolume = statfs,
): HealthCheck {
  return {
    part: 'disk',
    weight: 'dependency',
    check: async () => {
      const volumes = await Promise.all(
        options.paths.map(async (path) => {
          const percent = await readUsedPercent(path, readVolume);

          return { name: basename(path), percent };
        }),
      );

      const [fullest] = volumes
        .flatMap((volume) =>
          volume.percent === null ? [] : [{ name: volume.name, percent: volume.percent }],
        )
        .toSorted((left, right) => right.percent - left.percent);

      if (fullest !== undefined && fullest.percent >= options.fullPercent) {
        return {
          isReady: false,
          issues: [
            {
              key: 'full',
              text: `The volume that holds ${fullest.name} is ${String(fullest.percent)}% full.`,
              needsUser: false,
            },
          ],
        };
      }

      const unsized = volumes.find((volume) => volume.percent === null);

      return unsized === undefined
        ? { isReady: true }
        : { isReady: true, note: `the volume that holds ${unsized.name} doesn't tell its size` };
    },
  };
}

// Null for a volume that tells no size, as some network mounts do.
async function readUsedPercent(path: string, readVolume: ReadVolume): Promise<number | null> {
  try {
    const volume = await readVolume(path);

    // bavail leaves out the blocks that the filesystem reserves for root, so they count as used.
    return volume.blocks === 0
      ? null
      : Math.floor(((volume.blocks - volume.bavail) / volume.blocks) * 100);
  } catch (error) {
    const isMissing = error instanceof Error && 'code' in error && error.code === 'ENOENT';

    if (!isMissing || dirname(path) === path) {
      throw error;
    }

    return readUsedPercent(dirname(path), readVolume);
  }
}
