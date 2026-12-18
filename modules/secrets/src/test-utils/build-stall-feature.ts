import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { secret } from '../service/secret.ts';

const PAY = z.object({ card: z.string(), tab: z.string() });

// Pays with a card of its own at an open checkout. It never sees the card.
export function buildStallFeature(name = 'stall') {
  const kit = defineFeature<object>()({
    name,
    subjects: {},
    migrations: [],
    uses: {
      cards: secret({
        type: 'card',
        binding: {
          origins: ['https://shop.test'],
          methods: [],
          placement: { kind: 'typed', cardPart: 'number' },
        },
      }),
    },
  });

  const pay = kit.operation({
    description: 'Pays at an open checkout.',
    input: PAY,
    output: z.object({ page: z.string() }),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'host', id: 'shop.test' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Pay with the card.', fields: [] }),
    apply: (tx, input) => tx.send({ ...input, actionID: tx.action.id }),
    send: {
      intent: PAY.extend({ actionID: z.string() }),
      retry: { kind: 'never' },
      attempt: (intent, context) =>
        kit.uses.cards.fillPage({
          tab: intent.tab,
          fields: [{ control: 'E4', ref: intent.card }],
          submit: 'E9',
          actionID: intent.actionID,
          signal: context.signal,
        }),
      record: (_tx, _intent, outcome) => {
        const page = outcome.kind === 'done' ? outcome.sent : null;
        const answer = page === null ? undefined : done({ page });

        return Promise.resolve(answer);
      },
    },
  });

  return { feature: kit.feature({ operations: { [`${name}.pay`]: pay } }), cards: kit.uses.cards };
}
