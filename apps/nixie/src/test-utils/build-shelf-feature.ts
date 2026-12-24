import { defineFeature, done } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import type { Vault } from '@heynixie/vault';
import { z } from 'zod';

// A feature that keeps passwords for one made-up shop in the vault, and locks them.
export function buildShelfFeature(vault: Pick<Vault, 'entries'>) {
  const kit = defineFeature<object>()({ name: 'shelf', subjects: {}, migrations: [] });

  const lock = kit.operation({
    description: 'Locks a password.',
    input: z.object({ ref: z.string() }),
    output: z.object({ lockID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Lock a password.', fields: [] }),
    apply: async (tx, input) => {
      const locked = await vault.entries.lock(tx, [input.ref]);

      return done(locked);
    },
  });

  return {
    feature: kit.feature({ operations: { 'shelf.lock': lock } }),
    keep: async (wired: WiredTx, value: string): Promise<string> => {
      const kept = await vault.entries.put(
        { wired },
        {
          value,
          label: 'the shelf',
          sites: {
            origins: ['https://shelf.example'],
            methods: [],
            placement: { kind: 'typed' },
          },
        },
      );

      return kept.ref;
    },
  };
}
