import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { seedCancelledReminders } from './seed-cancelled-reminders.ts';
import type { InstalledStore } from './write-installed-store.ts';

// Copies a store whose tasks an earlier release turned into threads. Its story is invented, and its
// root key is a public test key.
export async function copyConvertedStore(folder: string): Promise<InstalledStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  const packed = await Bun.file(
    join(import.meta.dir, 'fixtures', 'converted', 'store.db.gz'),
  ).bytes();

  const rootKey = Uint8Array.from({ length: 32 }, (_, index) => index + 1);

  await writeFile(dataPath, Bun.gunzipSync(packed), { mode: 0o600 });
  await writeFile(rootKeyPath, rootKey, { mode: 0o600 });
  await seedCancelledReminders(dataPath);

  return { dataPath, rootKeyPath };
}
