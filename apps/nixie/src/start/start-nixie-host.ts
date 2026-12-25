import { openInstalledStore } from '@heynixie/store-sqlite';
import type { InstalledStoreOptions, StoreFiles } from '@heynixie/store-sqlite';
import { buildCopiedOpening } from './build-copied-opening.ts';
import { buildNixie } from './build-nixie.ts';
import { openPublicNetwork, openWiredHost } from './open-nixie-host.ts';
import type {
  NixieHostDeps,
  NixiePlanOptions,
  NixieWiring,
  OpenedHost,
} from './open-nixie-host.ts';

export interface NixieStartConfig extends NixiePlanOptions, StoreFiles {}

export interface NixieStartDeps extends NixieHostDeps, InstalledStoreOptions {}

// Starts the standard distribution on an installed store. A missing or empty data file, a missing
// root key and a store another host holds each refuse before any feature runs, and start never
// creates the data file. A start that upgrades the store copies it beside the data file first.
export function startNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<OpenedHost> {
  return startWiredHost(config, deps, {
    openNetwork: deps.openNetwork ?? openPublicNetwork,
    buildNixie,
  });
}

// The same start, on the network and the plan that the caller's functions make.
export async function startWiredHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
  wiring: Omit<NixieWiring, 'opening'>,
): Promise<OpenedHost> {
  const opened = await openInstalledStore(config, deps);

  if (opened.kind === 'refused') {
    return opened;
  }

  // This start serves nothing and reads no settings, so it has no web folder and no files folder.
  const places = { dataPath: config.dataPath, webDir: null, filesDir: null };
  const opening = buildCopiedOpening(opened, places, deps);

  return openWiredHost(opened.store, { ...wiring, opening }, config, deps);
}
