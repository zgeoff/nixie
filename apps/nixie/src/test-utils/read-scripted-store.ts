import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedModels } from './build-scripted-models.ts';
import { connectStoredModels } from './connect-stored-models.ts';
import { readInstalledStore } from './read-installed-store.ts';
import type { InstalledStoreBytes } from './read-installed-store.ts';
import { writeStoreBytes } from './write-store-bytes.ts';

// Made once per test process, because connecting the accounts takes longer than most tests. It is made
// while test files load, which keeps it out of the time of whichever test starts nixie first.
const template = await createTemplate();

// The bytes of an installed store with an account at each scripted model's provider, and of its root
// key. The conversation runs on the first of them.
export function readScriptedStore(): InstalledStoreBytes {
  return template;
}

async function createTemplate(): Promise<InstalledStoreBytes> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-scripted-'));

  try {
    const installed = await readInstalledStore();
    const store = await writeStoreBytes(folder, installed);

    // the time of the install, so no test starts a store changed after it
    const installedAtMs = Math.floor(performance.timeOrigin);

    await connectStoredModels(store, buildScriptedModels(), installedAtMs);

    return { data: await readFile(store.dataPath), rootKey: installed.rootKey };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
