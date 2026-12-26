import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SET_FILES, parseManifest, parseSetName } from '@heynixie/backup-set';
import type { Manifest } from '@heynixie/backup-set';
import { readOptionalText } from '@zgeoff/std';

export interface WaitingSet {
  readonly set: number;
  readonly folder: string;

  // Null for a format that this job doesn't know.
  readonly manifest: Manifest | null;
}

// Each whole set that has no receipt yet, oldest first, so the newest keys are always the newest
// set's.
export async function listWaitingSets(backupDir: string): Promise<readonly WaitingSet[]> {
  const names = await readdir(backupDir);
  const read = await Promise.all(names.map((name) => readWaitingSet(backupDir, name)));

  return read.filter((set) => set !== null).toSorted((left, right) => left.set - right.set);
}

async function readWaitingSet(backupDir: string, name: string): Promise<WaitingSet | null> {
  const set = parseSetName(name);

  if (set === null) {
    return null;
  }

  const folder = join(backupDir, name);

  const [marker, receipt, manifest] = await Promise.all([
    readOptionalText(join(folder, SET_FILES.complete)),
    readOptionalText(join(folder, SET_FILES.receipt)),
    readOptionalText(join(folder, SET_FILES.manifest)),
  ]);

  return marker === undefined || receipt !== undefined
    ? null
    : { set, folder, manifest: manifest === undefined ? null : parseManifest(manifest) };
}
