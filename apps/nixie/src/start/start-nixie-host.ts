import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixieHostOptions, OpenedHost } from './open-nixie-host.ts';
import { openNixieStore } from './open-nixie-store.ts';
import type { NixieStoreConfig, NixieStoreDeps } from './open-nixie-store.ts';

export interface NixieStartConfig
  extends Omit<NixieHostOptions, 'mode' | 'storePath'>, NixieStoreConfig {}

export interface NixieStartDeps extends NixieHostDeps, NixieStoreDeps {}

// Starts the standard distribution on an installed store. A missing or empty data file, a missing
// root key and a store another host holds each refuse before any feature runs, and start never
// creates the data file.
export async function startNixieHost(
  config: NixieStartConfig,
  deps: NixieStartDeps,
): Promise<OpenedHost> {
  const opened = await openNixieStore(config, deps);

  if (opened.kind === 'refused') {
    return opened;
  }

  return openNixieHost(
    opened.store,
    opened.keyRing,
    { ...config, mode: 'start', storePath: config.dataPath },
    deps,
  );
}
