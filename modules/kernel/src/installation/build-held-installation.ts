import type { Store } from '../core-tier/types.ts';
import type { HeldInstallation } from './installation-key.ts';
import type { Opening } from './open-installation.ts';

// The installation's parts as the opening gives them, with the copy before an upgrade made at most
// once, and its end step kept until a start succeeds.
export function buildHeldInstallation(store: Store, opening: Opening): HeldInstallation {
  const upgrade: { isCopied: boolean; end: (() => Promise<void>) | null } = {
    isCopied: false,
    end: null,
  };

  return {
    store,
    keyRing: opening.keyRing,
    clock: opening.clock,
    ids: opening.ids,
    roles: Object.entries(opening.roles).map(([role, label]) => ({ role, label })),
    beforeUpgrade: async () => {
      if (upgrade.isCopied || opening.beforeUpgrade === undefined) {
        return;
      }

      upgrade.end = await opening.beforeUpgrade();

      upgrade.isCopied = true;
    },
    endUpgrade: async () => {
      const end = upgrade.end;

      upgrade.end = null;

      await end?.();
    },
  };
}
