import { rmSync } from 'node:fs';
import { KEY_TABLES } from '@heynixie/events';
import type { Clock } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { writeStoreCopy } from '@heynixie/store-sqlite';

export interface UpgradeCopyRequest {
  readonly dataPath: string;
  readonly clock: Clock;
}

// Keeps one copy beside the store, taken before the latest upgrade, with its keys in a file apart. It
// replaces the copy before it, so what was forgotten since doesn't stay in a row of old copies.
export async function writeUpgradeCopy(store: Store, request: UpgradeCopyRequest): Promise<void> {
  const folder = `${request.dataPath}.before-upgrade`;
  const takenAtMs = request.clock.now();

  rmSync(folder, { recursive: true, force: true });
  rmSync(`${folder}.partial`, { recursive: true, force: true });

  await writeStoreCopy(store, {
    folder,
    copyID: `before-upgrade-${String(takenAtMs)}`,
    takenAtMs,
    apart: KEY_TABLES,
  });
}
