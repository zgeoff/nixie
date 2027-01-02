import { readScriptedStore } from './read-scripted-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeStoreBytes } from './write-store-bytes.ts';

// Writes an installed store whose accounts run the scripted models, and its root key, into folder.
export function writeScriptedStore(folder: string): Promise<InstalledStore> {
  return writeStoreBytes(folder, readScriptedStore());
}
