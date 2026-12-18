import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { parseSecretRef, secretsFor } from '../stored/secrets-for.ts';
import type { SecretsTables } from '../stored/types.ts';
import type { SecretScrub } from '../types.ts';
import type { SecretUses } from '../use/create-secret-door.ts';

type TillTables = SecretsTables<'till', 'card'>;

export interface TillOptions {
  readonly uses: SecretUses;
  readonly scrub: SecretScrub;
}

// Pays with a stored card that is typed into a checkout. It never sees the card.
export function createTillFeature(options: TillOptions) {
  const cards = secretsFor<TillTables>()({ owner: 'till', type: 'card', scrub: options.scrub });

  const kit = defineFeature<TillTables>()({
    name: 'till',
    subjects: { card: { shortIDPrefix: 'c' } },
    migrations: cards.migrations,
  });

  const pay = kit.operation({
    description: 'Pays at an open checkout.',
    input: z.object({ card: z.string(), tab: z.string() }),
    output: z.object({ page: z.string() }),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'host', id: 'shop.test' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Pay with the card.', fields: [] }),
    apply: (tx, input) => tx.send({ ...input, action: tx.action.id }),
    send: {
      intent: z.object({ card: z.string(), tab: z.string(), action: z.string() }),
      retry: { kind: 'never' },
      attempt: (intent, context) =>
        options.uses.fillPage({
          tab: intent.tab,
          fields: [
            {
              control: 'E4',
              use: {
                ref: parseSecretRef(intent.card),
                source: cards.source(parseSecretRef(intent.card), context.read),
                binding: {
                  origins: ['https://shop.test'],
                  methods: [],
                  placement: { kind: 'typed', cardPart: 'number' },
                },
              },
            },
          ],
          submit: 'E9',
          actionID: intent.action,
          signal: context.signal,
        }),
      record: (_tx, _intent, outcome) => {
        const page = outcome.kind === 'done' ? outcome.sent : null;
        const answer = page === null ? undefined : done({ page });

        return Promise.resolve(answer);
      },
    },
  });

  return {
    cards,
    addCard: kit.port((tx, value: string) => cards.create(tx, value, { label: 'the card' })),
    feature: kit.feature({
      operations: { 'till.pay': pay },
      projections: [kit.projection(cards.projection)],
    }),
  };
}
