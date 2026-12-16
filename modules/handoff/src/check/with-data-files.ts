import { systemClock } from '@heynixie/clock';
import { startDatabase } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { getDataFilePath } from '@heynixie/log/storage';

// Opens both databases of a data folder for reads, with no writer: no lock, no epoch and no
// migration. Closing the last connection removes the WAL files again, so the folder ends as it began.
export async function withDataFiles<T>(
  dataDir: string,
  fn: (reader: Log['writer']) => Promise<T>,
): Promise<T> {
  const db = startDatabase(getDataFilePath(dataDir, 'nixie.db'));
  const keys = startDatabase(getDataFilePath(dataDir, 'keys.db'), { secureDelete: true });

  try {
    return await fn({
      dataDir,
      db,
      keys,
      epoch: 0,
      clock: systemClock,
      commits: new EventTarget(),
    });
  } finally {
    await Promise.all([db.destroy(), keys.destroy()]);
  }
}
