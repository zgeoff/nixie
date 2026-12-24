import { defineFeature, done } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { z } from 'zod';

// A feature that keeps passwords for one made-up shop and locks them.
export function buildShelfFeature() {
  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: {},
    migrations: [],
    uses: {
      passwords: secrets.use({
        type: 'password',
        isRevealable: true,
        sites: {
          origins: ['https://shelf.example'],
          methods: [],
          placement: { kind: 'typed' },
        },
      }),
    },
  });

  const lock = kit.operation({
    description: 'Locks a password.',
    input: z.object({ ref: z.string() }),
    output: z.object({ lockID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Lock a password.', fields: [] }),
    apply: async (tx, input) => {
      const locked = await kit.uses.passwords.lock(tx, [input.ref]);

      return done(locked);
    },
  });

  return {
    feature: kit.feature({ operations: { 'shelf.lock': lock } }),
    keep: async (wired: WiredTx, value: string): Promise<string> => {
      const kept = await kit.uses.passwords.put({ wired }, { value, label: 'the shelf' });

      return kept.ref;
    },
  };
}
