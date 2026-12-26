import type { ExportPlaces } from '@heynixie/store-sqlite';
import { buildCopiedOpening } from './build-copied-opening.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';
import type { HeldStore } from './types.ts';

export type CopiedHostConfig = NixiePlanOptions & ExportPlaces;

// Starts the standard distribution's host on a store that is open and locked, with the copy that an
// upgrade takes first.
export function openCopiedHost(
  held: HeldStore,
  config: CopiedHostConfig,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const opening = buildCopiedOpening(held, config, deps);

  return openNixieHost(held.store, opening, config, deps);
}
