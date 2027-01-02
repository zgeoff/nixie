import { defineFeature } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { KeyHolder } from '../key-holder/types.ts';
import { secrets } from '../service/secrets.ts';
import { buildTestBrowsers } from './build-test-browsers.ts';
import { readStoreRows } from './read-store-rows.ts';

const PASSWORD = {
  type: 'password',
  isRevealable: true,
  sites: { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } },
} as const;

interface ShedTx {
  readonly wired: WiredTx;
}

// A shed that seals its passwords and holds the keys itself.
export async function startSealingHost() {
  // The keys that an action may use now, by their ID.
  const keys = new Map<string, Uint8Array>();
  const alsoKnown = new Set<string>();

  const keyHolder: KeyHolder = {
    feature: 'shed',
    howToOpen: 'Open it with the key under the pot.',
    readKey: (_wired, asked) => {
      const key = keys.get(asked.keyID);
      const copy = key === undefined ? null : new Uint8Array(key);

      return Promise.resolve(copy);
    },
    takeKey: (_actionID, keyID) => keys.delete(keyID),
    dropKeys: () => {
      keys.clear();
    },
  };

  const definition = { name: 'shed', subjects: {}, migrations: [] } as const;

  const kit = defineFeature<object>()({
    ...definition,
    uses: { passwords: secrets.sealable.use(PASSWORD) },
  });

  const passwords = kit.uses.passwords;
  const service = secrets.create({ browsers: buildTestBrowsers(), alsoKnown, keyHolder });

  const host = await startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  return {
    host,
    keys,
    passwords,
    service,
    write: <T>(work: (tx: ShedTx) => Promise<T>) =>
      host.host.writePorts((wired) => work({ wired })),
    readKeyID: async (ref: string) => {
      const list = await host.host.readPorts((wired) => passwords.list({ wired }));

      return list.kept.find((secret) => secret.ref === ref)?.keyID ?? null;
    },

    // Whether any row of the store holds the text as it is.
    readIsInStore: async (text: string) => {
      const tables = await readStoreRows(host.store);

      return JSON.stringify(tables).includes(text);
    },

    // Starts nixie again on the same store, with a shed that holds no keys and seals nothing.
    restartWithoutKeyHolder: () => {
      const plain = defineFeature<object>()({
        ...definition,
        uses: { passwords: secrets.use(PASSWORD) },
      });

      return host.restart(
        [plain.feature({ operations: {} })],
        [secrets.create({ browsers: buildTestBrowsers(), alsoKnown })],
      );
    },
  };
}
