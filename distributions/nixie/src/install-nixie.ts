import { install } from '@heynixie/core';
import type { Installed } from '@heynixie/core';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { nixieActorRoles } from './nixie-actor-roles.ts';
import type { NixieConfig, NixieInstallDeps } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';

// Creates a fresh installation with the owner and assistant actors. Refuses a store that already holds one.
export function installNixie(config: NixieConfig, deps: NixieInstallDeps = {}): Installed {
  const opened = openNixieKeyRing(config.rootKeyPath);

  if (opened.kind === 'refused') {
    return { kind: 'refused', reason: 'key', detail: opened.detail };
  }

  const store = openSqliteStore(config.dataPath);

  if (store.kind !== 'opened') {
    return {
      kind: 'refused',
      reason: 'check',
      detail: `could not open ${store.path} for writing (${store.kind})`,
    };
  }

  try {
    return install(
      {
        store: store.store,
        keyRing: opened.keyRing,
        features: buildNixieFeatures(),
        ...(deps.clock ? { clock: deps.clock } : {}),
      },
      nixieActorRoles.map((role) => ({ role })),
    );
  } finally {
    store.store.close();
  }
}
