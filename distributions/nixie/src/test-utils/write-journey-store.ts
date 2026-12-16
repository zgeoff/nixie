import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { installNixie } from '../install-nixie.ts';

export interface JourneyStore {
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

// Writes the store a journey starts on into folder: a fresh install, or, when importedDir is set, a
// copy of the store and root key that the v1 import wrote there, so the same journeys run on both.
export async function writeJourneyStore(
  folder: string,
  importedDir: string | undefined,
): Promise<JourneyStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  if (importedDir !== undefined) {
    await copyFile(join(importedDir, 'nixie.db'), dataPath);
    await copyFile(join(importedDir, 'root.key'), rootKeyPath);

    return { dataPath, rootKeyPath };
  }

  await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const installed = installNixie({ dataPath, rootKeyPath });

  invariant(installed.kind === 'installed', 'the install was refused');

  return { dataPath, rootKeyPath };
}
