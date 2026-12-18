import { closeSync, existsSync, fsyncSync, openSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import type { Clock } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { writeStoreCopy } from '@heynixie/store-sqlite';

export interface UpgradeCopyRequest {
  readonly dataPath: string;
  readonly clock: Clock;
}

// Keeps one copy beside the store, taken before the latest upgrade, with its keys in a file apart. Until
// a start on the new version succeeds it stays as it is, however many starts fail or are killed, so it
// always holds the store as the last working version left it. After that, the next upgrade replaces it.
export async function writeUpgradeCopy(store: Store, request: UpgradeCopyRequest): Promise<void> {
  const folder = toFolder(request.dataPath);
  const mark = toMark(request.dataPath);

  if (existsSync(mark) && existsSync(folder)) {
    return;
  }

  const takenAtMs = request.clock.now();

  rmSync(folder, { recursive: true, force: true });
  rmSync(`${folder}.partial`, { recursive: true, force: true });

  await writeStoreCopy(store, {
    folder,
    copyID: `before-upgrade-${String(takenAtMs)}`,
    takenAtMs,
    apart: KEY_TABLES,
  });

  // Nothing has changed the store yet, so a kill before this line only makes the same copy again.
  writeMark(mark);
}

// Call it once a start has succeeded, whether or not it upgraded anything.
export function endUpgrade(dataPath: string): void {
  rmSync(toMark(dataPath), { force: true });
}

function toFolder(dataPath: string): string {
  return `${dataPath}.before-upgrade`;
}

function toMark(dataPath: string): string {
  return `${dataPath}.upgrading`;
}

// On disk before the first migration runs.
function writeMark(path: string): void {
  for (const [target, flags] of [
    [path, 'w'],
    [dirname(path), 'r'],
  ] as const) {
    const file = openSync(target, flags);

    fsyncSync(file);
    closeSync(file);
  }
}
