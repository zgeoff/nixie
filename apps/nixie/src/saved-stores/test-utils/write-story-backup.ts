import type { Clock, Log } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { writeBackup } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';

export interface BackupPlace {
  readonly dataPath: string;

  // Where the backup goes, which must not exist yet.
  readonly folder: string;
  readonly clock: Clock;
  readonly log: Log;
}

// Backs up a running nixie's store as nixie backup does.
export async function writeStoryBackup(store: Store, place: BackupPlace): Promise<void> {
  const written = await writeBackup(store, {
    ...place,
    ids: systemIDs,
    filesDir: null,
    listKeptFiles: () => Promise.resolve([]),
  });

  invariant(written.kind === 'written', () => `not backed up: ${JSON.stringify(written)}`);
}
