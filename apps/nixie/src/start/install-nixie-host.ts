import { closeSync, openSync } from 'node:fs';
import { activateImport } from '@heynixie/kernel';
import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { startOnInstallation } from './open-nixie-host.ts';
import type { NixieHost } from './open-nixie-host.ts';
import { openNixieInstallation } from './open-nixie-installation.ts';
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

  // The host that writes the rules closes its store as it stops, and activation still needs it.
  const store = { ...opened.store, close: () => Promise.resolve() };

  const installed = await installOnStore({ store, keyRing: key.keyRing }, config, deps, points);

  await opened.store.close();

  return installed;
}

interface NewStore {
  readonly store: Store;
  readonly keyRing: KeyRing;
}

async function installOnStore(
  opened: NewStore,
  config: NixieStartConfig,
  deps: NixieStartDeps,
  points: InstallPoints,
): Promise<Installed> {
  // An install runs no model, no code and no encoder.
  const idle = { clock: deps.clock, ids: deps.ids };

  const installation = await openNixieInstallation(
    opened.store,
    opened.keyRing,
    { mode: 'stage' },
    idle,
  );

  if (installation.kind === 'refused') {
    return installation;
  }

  const started = await startOnInstallation(installation, config, idle);

  if (started.kind === 'refused') {
    return started;
  }

  const seeded = await writeStarterRules(started.nixie, points);

  await started.nixie.stop();

  if (seeded.kind === 'refused') {
    return seeded;
  }

  const activated = await activateImport(installation, null);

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

type Seeded =
  | { readonly kind: 'written' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Writes each starter rule as yours.
async function writeStarterRules(nixie: NixieHost, points: InstallPoints): Promise<Seeded> {
  const you = nixie.host.capability(nixie.actors.owner, ['rules.change']);

  for (const body of buildNixieStarterRules(nixie.actors)) {
    const written = await you.act('rules.change', { kind: 'write', body });

    if (written.kind !== 'done') {
      return {
        kind: 'refused',
        reason: 'starter-rules',
        detail: `the starter rule ${body.name} ended ${written.kind}, so the store stays staged; move the file aside, then run the install again`,
      };
    }

    await points.afterStarterRule?.();
  }

  return { kind: 'written' };
}
