import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { buildCopiedOpening } from './build-copied-opening.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';
import type { NixieSettings } from './pick-nixie-settings.ts';

export interface CopiedHostConfig extends NixiePlanOptions, Pick<NixieSettings, 'serve'> {
  readonly dataPath: string;
}

// Starts the standard distribution's host on a store that is open and locked, with the copy that an
// upgrade takes first.
export function openCopiedHost(
  store: Store,
  keyRing: KeyRing,
  config: CopiedHostConfig,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const opening = buildCopiedOpening(
    store,
    keyRing,
    { dataPath: config.dataPath, webDir: config.serve?.webDir ?? null },
    deps,
  );

  return openNixieHost(store, opening, config, deps);
}
