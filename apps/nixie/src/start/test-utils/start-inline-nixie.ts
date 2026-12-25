import { openRootKeyRing } from '@heynixie/store-sqlite';
import { openInlineStore } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { buildNixie } from '../build-nixie.ts';
import { openPublicNetwork } from '../open-nixie-host.ts';
import type { NixieWiring, OpenedHost } from '../open-nixie-host.ts';
import { startHeldHost } from '../start-nixie-host.ts';
import type { NixieStartConfig, NixieStartDeps } from '../start-nixie-host.ts';

// Starts nixie on an installed store as nixie start does, with its queries on the test's own thread,
// which takes half the time. A test of the start itself, or of what a store's own thread does, starts
// the product's way. The caller stops the host.
export async function startInlineNixie(
  config: NixieStartConfig,
  deps: NixieStartDeps,
  wiring: Partial<Omit<NixieWiring, 'opening'>> = {},
): Promise<OpenedHost> {
  const key = openRootKeyRing(config.rootKeyPath);

  invariant(key.kind === 'opened', () => `the root key did not open: ${JSON.stringify(key)}`);

  const store = await openInlineStore(config.dataPath, deps);

  return startHeldHost(
    { store, keyRing: key.keyRing, rootKeyTexts: key.rootKeyTexts },
    config,
    deps,
    { openNetwork: deps.openNetwork ?? openPublicNetwork, buildNixie, ...wiring },
  );
}
