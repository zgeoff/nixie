import { createInstallation } from '@heynixie/kernel';
import type { CreatedInstallation, KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openNewStore } from '@heynixie/store-sqlite';
import { StarterRuleError } from '../rules/make-starter-rules.ts';
import type { Nixie } from './assemble-nixie.ts';
import { buildNixie } from './build-nixie.ts';
import { NIXIE_ROLES } from './constants.ts';
import { resolveStagedCreation } from './resolve-staged-creation.ts';
import type { NixieStartConfig, NixieStartDeps } from './start-nixie-host.ts';
import type { NixieParts, NixieRole } from './types.ts';

export type Installed =
  | { readonly kind: 'installed' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Creates the installation in a new data file, with the starter rules written as yours, and
// switches it on in one commit; a start refuses the store before that. Refuses any file already at
// the path, because an empty file an interrupted install left looks like a new store.
export async function installNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<Installed> {
  const opened = await openNewStore(config, { log: deps.log });

  if (opened.kind === 'refused') {
    return opened;
  }

  try {
    const created = await createNixieInstallation(opened.store, opened.keyRing, {
      ...config,
      clock: deps.clock,
      ids: deps.ids,
      log: deps.log,
      mountedSecrets: new Set(opened.rootKeyTexts),
    });

    return created.kind === 'created' ? { kind: 'installed' } : created;
  } catch (error) {
    if (error instanceof StarterRuleError) {
      return {
        kind: 'refused',
        reason: 'starter-rules',
        detail: `${error.message}, so the store stays staged. Keep the file and retry the install at a new path`,
      };
    }

    throw error;
  }
}

// Creates the standard distribution's installation on an empty store, applying starter rules, and
// closes the store and the search. Its parts run no turn and open no encoder, so it never reaches the
// model.
export function createNixieInstallation(
  store: Store,
  keyRing: KeyRing,
  parts: NixieParts,
): Promise<CreatedInstallation<NixieRole>> {
  const held: { nixie: Nixie | null } = { nixie: null };

  return resolveStagedCreation(
    createInstallation(store, {
      keyRing,
      clock: parts.clock,
      ids: parts.ids,
      roles: NIXIE_ROLES,
      build: (actors) => {
        const nixie = buildNixie(actors, { ...parts, threadUpgrade: 'mark' });

        held.nixie = nixie;

        return { plan: nixie.plan, initialize: nixie.initialize };
      },
    }),
    () => held.nixie?.built.search ?? null,
  );
}
