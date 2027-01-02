import { readScriptedStore } from './read-scripted-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeStoreBytes } from './write-store-bytes.ts';

export function writeScriptedStore(folder: string): Promise<InstalledStore> {
  return writeStoreBytes(folder, readScriptedStore());
}
