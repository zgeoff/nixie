import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import type { Desktop } from './build-studio.ts';

const ORDER = z.object({ order: z.string() });

// Pays on a desktop that another feature has, through what that feature gave the distribution.
export function buildTill(desktop: Desktop) {
  const kit = defineFeature<object>()({ name: 'till', subjects: {}, migrations: [] });

  return kit.feature({
    operations: {
      'till.pay': kit.operation({
        description: 'Pays for an order.',
        input: ORDER,
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'host', id: 'shop.test' }],
          widensAccess: false,
          uses: desktop.uses,
        }),
        describe: (input) => ({ sentence: `Pay for ${input.order}`, fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: ORDER,
          retry: { kind: 'repeatable' },
          attempt: async (intent) => {
            await desktop.write('paid', intent.order);

            return intent.order;
          },
          record: (_tx, intent, outcome) => {
            const result = outcome.kind === 'done' ? done(intent.order) : undefined;

            return Promise.resolve(result);
          },
        },
      }),
    },
  });
}
