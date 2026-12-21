import { closeSync, openSync } from 'node:fs';
import { createInstallation } from '@heynixie/kernel';
import type { CreatedInstallation, Import, KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { StarterRuleError, makeStarterRules } from '../rules/make-starter-rules.ts';
import type { StarterRulePoints } from '../rules/make-starter-rules.ts';
import type { Nixie, NixieParts } from './build-nixie.ts';
import { buildNixie } from './build-nixie.ts';
import { NIXIE_ROLES } from './constants.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';
import type { NixieStartConfig, NixieStartDeps } from './start-nixie-host.ts';
import type { Actors, NixieRole } from './types.ts';

export type Installed =
  | { readonly kind: 'installed' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Creates the installation in a new data file, with the starter rules written as yours, and
// switches it on in one commit; a start refuses the store before that. Refuses any file already at
// the path, because an empty file an interrupted import left looks like a new store.
export function installNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<Installed> {
  return installNixieHostAt(config, deps, {});
}

export async function installNixieHostAt(
  config: NixieStartConfig,
  deps: NixieStartDeps,
  points: StarterRulePoints,
): Promise<Installed> {
  const key = openNixieKeyRing(config.rootKeyPath);

  if (key.kind === 'refused') {
    return key;
  }

  if (!createDataFile(config.dataPath)) {
    return {
      kind: 'refused',
      reason: 'exists',
      detail: `a file is already at ${config.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
    };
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

  try {
    const created = await createNixieInstallation(
      opened.store,
      key.keyRing,
      { ...config, clock: deps.clock, ids: deps.ids },
      (readActors) => [makeStarterRules(readActors, points)],
    );

    return created.kind === 'created' ? { kind: 'installed' } : created;
  } catch (error) {
    if (error instanceof StarterRuleError) {
      return {
        kind: 'refused',
        reason: 'starter-rules',
        detail: `${error.message}, so the store stays staged; move the file aside, then run the install again`,
      };
    }

    throw error;
  }
}

// Creates the standard distribution's installation on an empty store, running the imports the
// caller lists for its actors, and closes the store and the search. Its parts run no turn and open
// no encoder, so it never reaches the model.
export async function createNixieInstallation(
  store: Store,
  keyRing: KeyRing,
  parts: NixieParts,
  listImports: (readActors: () => Actors) => readonly Import<NixieRole>[],
): Promise<CreatedInstallation<NixieRole>> {
  const held: { actors: Actors | null; nixie: Nixie | null } = { actors: null, nixie: null };

  const readActors = (): Actors => {
    invariant(held.actors !== null, 'an import ran before the installation had its actors');

    return held.actors;
  };

  try {
    return await createInstallation(store, {
      keyRing,
      clock: parts.clock,
      ids: parts.ids,
      roles: NIXIE_ROLES,
      build: (actors) => {
        held.actors = actors;
        held.nixie = buildNixie(actors, parts);

        return held.nixie;
      },
      imports: listImports(readActors),
    });
  } finally {
    // Staging built search's keyword indexes, which a refused or failed install never stopped.
    await held.nixie?.built.search.close();
  }
}

// False when a file is already at the path.
function createDataFile(dataPath: string): boolean {
  try {
    closeSync(openSync(dataPath, 'wx', 0o600));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return false;
    }

    throw error;
  }

  return true;
}
