import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStore } from './write-installed-store.ts';

export type JourneyVariant = 'journey' | 'empty' | 'combined';

// These synthetic stores went through the retired importer with a zero test key. Keep their
// original schema so a start exercises every upgrade since that import.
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

  return store;
}
