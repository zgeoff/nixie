import type { Store } from '../core-tier/types.ts';
import type { HeldInstallation } from './installation-key.ts';
import type { InstallationParts, StoreGuards } from './open-installation.ts';

// The installation's parts as the opening gives them, with the copy before an upgrade made at most
// once. The guards are null for a new store, which holds nothing to copy.
export function buildHeldInstallation(
  store: Store,
  opening: InstallationParts,
  guards: StoreGuards | null,
): HeldInstallation {
  const upgrade = { isCopied: false };

  return {
    store,
    keyRing: opening.keyRing,
    clock: opening.clock,
    ids: opening.ids,
    roles: Object.entries(opening.roles).map(([role, label]) => ({ role, label })),
    rootKeyTexts: guards?.rootKeyTexts ?? [],
    beforeUpgrade: async () => {
      if (upgrade.isCopied) {
        return null;
      }

      const refusal = await guards?.beforeUpgrade?.();

      upgrade.isCopied = refusal === undefined || refusal === null;

      return refusal ?? null;
    },
    endUpgrade: async () => {
      await guards?.endUpgrade?.();
    },
  };
}
