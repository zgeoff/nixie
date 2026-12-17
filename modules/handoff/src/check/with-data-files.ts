import { systemClock } from '@heynixie/clock';
import { startDatabase } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { getDataFilePath } from '@heynixie/log/storage';

// Opens both databases of a data folder read-only, with no writer: no lock, no epoch, no migration
// and no change to either database file.
export async function withDataFiles<T>(
  dataDir: string,
  fn: (reader: Log['writer']) => Promise<T>,
): Promise<T> {
  const db = startDatabase(getDataFilePath(dataDir, 'nixie.db'), { readonly: true });
  const keys = startDatabase(getDataFilePath(dataDir, 'keys.db'), { readonly: true });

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
