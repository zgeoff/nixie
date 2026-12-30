import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStore } from './write-installed-store.ts';

// Give each conversion a fresh writable copy of the stopped launch-main store.
// The synthetic story uses a public test key that production installations never use.
export async function copyThreadUpgradeStore(
  folder: string,
  state: 'unsettled' | 'settled' = 'unsettled',
): Promise<InstalledStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');
  const file = state === 'settled' ? 'settled-store.db.gz' : 'store.db.gz';

  const packed = await Bun.file(join(import.meta.dir, 'fixtures/threads-upgrade', file)).bytes();

  await writeFile(dataPath, Bun.gunzipSync(packed), { mode: 0o600, flag: 'wx' });

  await writeFile(
    rootKeyPath,
    Uint8Array.from({ length: 32 }, (_, index) => index + 1),
    {
      mode: 0o600,
      flag: 'wx',
    },
  );

  return { dataPath, rootKeyPath };
}
