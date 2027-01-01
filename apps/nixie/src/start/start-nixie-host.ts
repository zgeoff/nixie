import { createStageCleanup, openInstalledStore } from '@heynixie/store-sqlite';
import type { StoreFiles } from '@heynixie/store-sqlite';
import { listNixieFeatures } from '../schema/list-nixie-features.ts';
import { buildNixie } from './build-nixie.ts';
import { buildStoreOpening } from './build-store-opening.ts';
import { NIXIE_ROLES } from './constants.ts';
import { openPublicNetwork, openWiredHost } from './open-nixie-host.ts';
import type {
  NixieHostDeps,
  NixiePlanOptions,
  NixieWiring,
  OpenedHost,
} from './open-nixie-host.ts';
import type { HeldStore } from './types.ts';

export interface NixieStartConfig extends NixiePlanOptions, StoreFiles {}

export type NixieStartDeps = NixieHostDeps;

// Starts the standard distribution on an installed store. A missing or empty data file, a missing
// root key and a store another host holds each refuse before any feature runs, and start never
// creates the data file.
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
  const opened = await openInstalledStore(config, {
    log: deps.log,
    features: listNixieFeatures(),
    roles: NIXIE_ROLES,
  });

  return opened.kind === 'refused' ? opened : startHeldHost(opened, config, deps, wiring);
}

// The same start, on a store that is already open. A refusal closes the store.
export async function startHeldHost(
  held: HeldStore,
  config: NixieStartConfig,
  deps: NixieStartDeps,
  wiring: Omit<NixieWiring, 'opening'>,
): Promise<OpenedHost> {
  // This start serves nothing and reads no settings, so it has no web folder and no files folder.
  const places = {
    dataPath: config.dataPath,
    rootKeyPath: config.rootKeyPath,
    webDir: null,
    filesDir: null,
  };

  const clearStages = createStageCleanup(places.dataPath, [places.rootKeyPath], deps.log);
  const opening = buildStoreOpening(held, places, deps);

  const hosted = await openWiredHost(held.store, { ...wiring, opening }, config, deps);

  if (hosted.kind === 'started') {
    clearStages();
  }

  return hosted;
}
