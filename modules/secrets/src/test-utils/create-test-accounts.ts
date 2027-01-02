import { defineFeature } from '@heynixie/kernel';
import type { WiredRead, WiredTx } from '@heynixie/kernel';
import { secrets } from '../service/secrets.ts';
import type { Sites } from '../types.ts';

interface Key {
  readonly connectionID: string;
  readonly sites: Sites;
  readonly value: string;
}

export function createTestAccounts(releaseSites: readonly Sites[]) {
  const keys = secrets.use({ type: 'api', releaseSites });

  const kit = defineFeature<object>()({
    name: 'nursery',
    subjects: {},
    migrations: [],
    uses: { keys },
  });

  const read = async (wired: WiredRead, connectionID: string) => {
    const list = await keys.list({ wired });

    return list.kept.find((item) => item.label === connectionID);
  };

  return {
    feature: kit.feature({ operations: {} }),
    connect: async (wired: WiredTx, key: Key) => {
      const before = await read(wired, key.connectionID);

      const value = key.value.trim();

      const change =
        before === undefined
          ? { label: key.connectionID, sites: key.sites, value }
          : { ref: before.ref, value };

      return keys.put({ wired }, change);
    },
    disconnect: async (wired: WiredTx, connectionID: string) => {
      const before = await read(wired, connectionID);

      return before !== undefined && keys.remove({ wired }, before.ref);
    },
    resolve: async (wired: WiredRead, connectionID: string, grantID?: string) => {
      const kept = await read(wired, connectionID);

      if (kept === undefined || (grantID !== undefined && kept.ref !== grantID)) {
        return null;
      }

      return {
        grantID: kept.ref,
        secret: keys.seal(kept.ref),
        revision: 1,
        uses: [],
        label: connectionID,
      };
    },
  };
}
