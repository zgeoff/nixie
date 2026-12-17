import { closeSync, openSync } from 'node:fs';
import { install } from '@heynixie/core';
import type { Installed } from '@heynixie/core';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { nixieActorRoles } from './nixie-actor-roles.ts';
import type { NixieConfig, NixieInstallDeps } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';

// Creates a fresh installation with the owner and assistant actors in a new file. Refuses any file
// already at the path: core can't tell an empty file an interrupted import left from a new store.
export function installNixie(config: NixieConfig, deps: NixieInstallDeps = {}): Installed {
  const opened = openNixieKeyRing(config.rootKeyPath);

  if (opened.kind === 'refused') {
    return { kind: 'refused', reason: 'key', detail: opened.detail };
  }

  const created = createDataFile(config.dataPath);

  if (created.kind === 'exists') {
    return {
      kind: 'refused',
      reason: 'check',
      detail: `a file is already at ${config.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
    };
  }

  const store = openSqliteStore(config.dataPath);

  if (store.kind !== 'opened') {
    return {
      kind: 'refused',
      reason: 'check',
      detail: `could not open ${store.path} for writing (${store.kind})`,
    };
  }

  const keywordIndex = openKeywordIndex();

  try {
    return install(
      {
        store: store.store,
        keyRing: opened.keyRing,
        features: buildNixieFeatures({ keywordIndex }),
        clock: deps.clock ?? systemClock,
      },
      nixieActorRoles.map((role) => ({ role })),
    );
  } finally {
    keywordIndex.close();
    store.store.close();
  }
}

function createDataFile(dataPath: string): { kind: 'created' } | { kind: 'exists' } {
  try {
    closeSync(openSync(dataPath, 'wx', 0o600));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return { kind: 'exists' };
    }

    throw error;
  }

  return { kind: 'created' };
}
