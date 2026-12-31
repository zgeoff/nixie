import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStore } from './write-installed-store.ts';

// Copies a store that the last nixie with reminders wrote, with invented text and a public test key.
// Each holds a delivered and a cancelled reminder and an open card for a new one. 'waiting' holds two
// more that still wait, one of them repeating, and 'settled' has both cancelled.
export async function copyRemindersStore(
  folder: string,
  kind: 'settled' | 'waiting',
): Promise<InstalledStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  const packed = await Bun.file(
    join(import.meta.dir, 'fixtures', 'reminders', `${kind}.db.gz`),
  ).bytes();

  const rootKey = Uint8Array.from({ length: 32 }, (_, index) => index + 1);

  await writeFile(dataPath, Bun.gunzipSync(packed), { mode: 0o600 });
  await writeFile(rootKeyPath, rootKey, { mode: 0o600 });

  return { dataPath, rootKeyPath };
}
