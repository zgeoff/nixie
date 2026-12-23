import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { checkDataFile } from './check-data-file.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';

export interface NixieStoreConfig {
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

export interface NixieStoreDeps {
  // Gets each error a commit hook threw; the write that queued the hook still returns its result.
  readonly onCommitHookError: (error: unknown) => void;

  // Gets each secret that is read from a mounted file, for the vault to scrub. Left out, the vault
  // knows only the secrets it keeps.
  readonly mountedSecrets?: Set<string>;
}

export type OpenedStore =
  | { readonly kind: 'opened'; readonly store: Store; readonly keyRing: KeyRing }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Checks the data file and the root key, then opens the store and holds its writer lock, so a
// caller can refuse before it starts anything outside the store. It never creates the data file.
export async function openNixieStore(
  config: NixieStoreConfig,
  deps: NixieStoreDeps,
): Promise<OpenedStore> {
  const issue = checkDataFile(config.dataPath);

  if (issue !== null) {
    return { kind: 'refused', ...issue };
  }

  const key = openNixieKeyRing(config.rootKeyPath);

  if (key.kind === 'refused') {
    return key;
  }

  const opened = await openSqliteStore(config.dataPath, {
    onCommitHookError: deps.onCommitHookError,
  });

  if (opened.kind !== 'opened') {
    return {
      kind: 'refused',
      reason: `store-${opened.kind}`,
      detail: opened.kind === 'unreadable' ? opened.reason : opened.path,
    };
  }

  for (const text of key.rootKeyTexts) {
    deps.mountedSecrets?.add(text);
  }

  return { kind: 'opened', store: opened.store, keyRing: key.keyRing };
}
