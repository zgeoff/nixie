import { closeSync, openSync } from 'node:fs';
import { activateImport, stageImport } from '@heynixie/kernel';
import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { buildNixieHostPlan } from './build-nixie-host-plan.ts';
import { openNixieHost } from './open-nixie-host.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';
import type { NixieStartConfig, NixieStartDeps } from './start-nixie-host.ts';

export type Installed =
  | { readonly kind: 'installed' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

export interface InstallPoints {
  // Runs after each starter rule commits, so a test can stop the install part way.
  readonly afterStarterRule?: () => Promise<void>;
}

// Stages the installation in a new data file, writes the starter rules as yours, then activates it;
// a start refuses the store before that. Refuses any file already at the path, because an empty
// file an interrupted import left looks like a new store.
export function installNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<Installed> {
  return installNixieHostAt(config, deps, {});
}

export async function installNixieHostAt(
  config: NixieStartConfig,
  deps: NixieStartDeps,
  points: InstallPoints,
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

  const store = opened.store;

  const staging = buildNixieHostPlan(store, key.keyRing, config, {
    clock: deps.clock,
    ids: deps.ids,
  });

  let staged: Awaited<ReturnType<typeof stageImport>>;

  try {
    staged = await stageImport(staging.plan, []);
  } finally {
    await staging.closeSearch();
  }

  if (staged.kind === 'refused') {
    await store.close();

    return staged;
  }

  // The seeding host closes its store when it stops, and activation still runs on that store.
  const seeded = await writeStarterRules(
    { store: { ...store, close: () => Promise.resolve() }, keyRing: key.keyRing },
    config,
    deps,
    points,
  );

  if (seeded.kind === 'refused') {
    await store.close();

    return seeded;
  }

  const activated = await activateImport(
    { store, clock: deps.clock, actors: staging.plan.actors },
    null,
  );

  await store.close();

  return activated.kind === 'activated'
    ? { kind: 'installed' }
    : { kind: 'refused', reason: activated.reason, detail: activated.detail };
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

interface StagedStore {
  readonly store: Store;
  readonly keyRing: KeyRing;
}

type Seeded =
  | { readonly kind: 'written' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Writes each starter rule as yours on a host over the staged store, then stops that host.
async function writeStarterRules(
  opened: StagedStore,
  config: NixieStartConfig,
  deps: NixieStartDeps,
  points: InstallPoints,
): Promise<Seeded> {
  const started = await openNixieHost(
    opened.store,
    opened.keyRing,
    { ...config, mode: 'conversion' },
    deps,
  );

  if (started.kind === 'refused') {
    return started;
  }

  const you = started.nixie.host.capability(started.nixie.actors.owner, ['rules.change']);

  for (const body of buildNixieStarterRules(started.nixie.actors)) {
    const written = await you.act('rules.change', { kind: 'write', body });

    if (written.kind !== 'done') {
      await started.nixie.stop();

      return {
        kind: 'refused',
        reason: 'starter-rules',
        detail: `the starter rule ${body.name} ended ${written.kind}, so the store stays staged; move the file aside, then run the install again`,
      };
    }

    await points.afterStarterRule?.();
  }

  await started.nixie.stop();

  return { kind: 'written' };
}
