import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { LogFilePlaces } from '../export/make-log-file-writer.ts';
import { buildCopiedOpening } from './build-copied-opening.ts';
import { openNixieHost } from './open-nixie-host.ts';
import type { NixieHostDeps, NixiePlanOptions, OpenedHost } from './open-nixie-host.ts';

export type CopiedHostConfig = NixiePlanOptions & LogFilePlaces;

// Starts the standard distribution's host on a store that is open and locked, with the copy that an
// upgrade takes first.
export function openCopiedHost(
  store: Store,
  keyRing: KeyRing,
  config: CopiedHostConfig,
  deps: NixieHostDeps,
): Promise<OpenedHost> {
  const opening = buildCopiedOpening(store, keyRing, config, deps);

  return openNixieHost(store, opening, config, deps);
}
