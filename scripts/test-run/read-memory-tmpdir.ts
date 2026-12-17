import type { StatsFs } from 'node:fs';
import { readFileSync, statfsSync } from 'node:fs';

export interface MemoryTmpdirReads {
  readonly readMounts: () => string;

  readonly readStats: (path: string) => Pick<StatsFs, 'bavail' | 'bsize'>;
}

const memoryTmpdir = '/dev/shm';

// The temp folders of one test run stay well under this, and Docker's default /dev/shm of 64 MiB
// falls short of it.
const minFreeBytes = 512 * 1024 * 1024;

const hostReads: MemoryTmpdirReads = {
  readMounts: () => readFileSync('/proc/self/mounts', 'utf8'),
  readStats: statfsSync,
};

// Some tests run a program that they write in their temp folder, which a noexec mount, common for
// /dev/shm, would refuse to start. Returns null when the host has no memory to lend.
export function readMemoryTmpdir(reads: Readonly<MemoryTmpdirReads> = hostReads): string | null {
  try {
    const options = findTmpfsOptions(reads.readMounts());
    const stats = reads.readStats(memoryTmpdir);

    if (
      options === null ||
      options.includes('noexec') ||
      stats.bavail * stats.bsize < minFreeBytes
    ) {
      return null;
    }

    return memoryTmpdir;
  } catch {
    return null;
  }
}

function findTmpfsOptions(mounts: string): readonly string[] | null {
  const fields = mounts
    .split('\n')
    .map((line) => line.split(' '))
    .findLast((line) => line[1] === memoryTmpdir);

  return fields?.[2] === 'tmpfs' ? (fields[3] ?? '').split(',') : null;
}
