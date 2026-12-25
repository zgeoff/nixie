import { chmod, chown, lstat, mkdir, rm } from 'node:fs/promises';
import type { DiskEntry } from './build-disk-entries.ts';

// Creates the home, the profile and the files, and gives each its owner and mode. A copy that the
// server made, such as the move from an earlier release, wrote its files as root, so a start sets
// the owners again.
export async function prepareDisk(entries: readonly DiskEntry[]): Promise<void> {
  for (const entry of entries) {
    await removeStandIn(entry.path);
    await mkdir(entry.path, { recursive: true });

    if (entry.isRecursive) {
      writeOwners(entry);
    } else {
      await chown(entry.path, entry.uid, entry.gid);
    }

    await chmod(entry.path, entry.mode);
  }
}

// Someone at the terminal can move a folder away and leave a link or a file in its place. Root
// removes that, and never follows it.
async function removeStandIn(path: string): Promise<void> {
  const info = await lstat(path).catch(() => null);

  if (info !== null && !info.isDirectory()) {
    await rm(path);
  }
}

// A file with a second name can be one of the system's, so it keeps its owner. A link gets the owner
// itself, and what it points at does not.
function writeOwners(entry: DiskEntry): void {
  const owner = `${String(entry.uid)}:${String(entry.gid)}`;

  const chowned = Bun.spawnSync([
    'find',
    '-P',
    entry.path,
    '-type',
    'f',
    '-links',
    '+1',
    '-o',
    '-exec',
    'chown',
    '--no-dereference',
    owner,
    '{}',
    '+',
  ]);

  if (chowned.exitCode !== 0) {
    throw new Error(`could not set the owner of ${entry.path}: ${chowned.stderr.toString()}`);
  }
}
