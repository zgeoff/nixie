import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { seedCancelledReminders } from './seed-cancelled-reminders.ts';
import type { InstalledStore } from './write-installed-store.ts';

export type JourneyVariant = 'journey' | 'empty' | 'combined';

// Keep the original schema so startup tests every upgrade on a copy of the store.
// Each fixture uses 32 zero bytes as its test root key.
export async function copyImportedJourneyStore(
  folder: string,
  variant: JourneyVariant,
): Promise<InstalledStore> {
  const target = join(folder, variant);
  const store = { dataPath: join(target, 'nixie.db'), rootKeyPath: join(target, 'root.key') };

  const packed = await Bun.file(
    join(import.meta.dir, 'fixtures', 'imported', `${variant}.db.gz`),
  ).bytes();

  await mkdir(target);
  await writeFile(store.rootKeyPath, new Uint8Array(32), { mode: 0o600 });
  await writeFile(store.dataPath, Bun.gunzipSync(packed), { mode: 0o600 });

  // The empty store never had reminders, so it has no table to change.
  if (variant !== 'empty') {
    await seedCancelledReminders(store.dataPath);
  }

  return store;
}
