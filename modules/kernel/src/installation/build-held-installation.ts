import type { Store } from '../core-tier/types.ts';
import type { HeldInstallation } from './installation-key.ts';
import type { InstallationParts, StoreGuards } from './open-installation.ts';

// The installation's parts as the opening gives them. The guards are null for a new store.
export function buildHeldInstallation(
  store: Store,
  opening: InstallationParts,
  guards: StoreGuards | null,
): HeldInstallation {
  return {
    store,
    keyRing: opening.keyRing,
    clock: opening.clock,
    ids: opening.ids,
    roles: Object.entries(opening.roles).map(([role, label]) => ({ role, label })),
    rootKeyTexts: guards?.rootKeyTexts ?? [],
  };
}
