import { checkDataFile } from './check-data-file.ts';
import { openKeyedStore } from './open-keyed-store.ts';
import { openRootKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore, StoreFiles } from './types.ts';

export interface InstalledStoreOptions {
  // Gets each error a commit hook threw; the write that queued the hook still returns its result.
  readonly onCommitHookError: (error: unknown) => void;

  // Gets the root key as text, for the vault to scrub. Left out, nobody scrubs it.
  readonly mountedSecrets?: Set<string>;
}

// Checks the data file and the root key, then opens the store and holds its writer lock, so a
// caller can refuse before it starts anything outside the store. It never creates the data file.
export async function openInstalledStore(
  files: StoreFiles,
  options: InstalledStoreOptions,
): Promise<OpenedKeyedStore> {
  const issue = checkDataFile(files.dataPath);

  if (issue !== null) {
    return { kind: 'refused', ...issue };
  }

  const key = openRootKeyRing(files.rootKeyPath);

  if (key.kind === 'refused') {
    return key;
  }

  const opened = await openKeyedStore(files.dataPath, key.keyRing, options);

  if (opened.kind === 'opened') {
    for (const text of key.rootKeyTexts) {
      options.mountedSecrets?.add(text);
    }
  }

  return opened;
}
