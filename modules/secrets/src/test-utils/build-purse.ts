import { defineFeature, done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { secret } from '../service/secret.ts';

const CARD = z.object({ card: z.string() });
const PAY = CARD.extend({ tab: z.string() });
const PAID = z.object({ page: z.string() });
const NEW = z.object({ value: z.string(), label: z.string() });
const FILL = PAY.extend({ actionID: z.string() });
const NOTHING = z.null();
const gone = z.object({ kind: z.literal('no-card') });
const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

// Keeps the user's cards, and pays with one at an open checkout. It never sees a card.
export function buildPurse() {
  const kit = defineFeature<object>()({
    name: 'purse',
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

  const cards = kit.uses.cards;

  const feature = kit.feature({
    operations: {
      'purse.add': kit.operation({
        description: 'Keeps a card.',
        input: NEW,
        secret: { input: ['value'] },
        output: CARD,
        impact: () => inside,
        describe: (input) => ({ sentence: `Keep the card ${input.label}`, fields: [] }),
        apply: async (tx, input) => {
          const head = await cards.add(tx.wired, input);

          return done({ card: head.ref });
        },
      }),
      'purse.pay': kit.operation({
        description: 'Pays at an open checkout.',
        input: PAY,
        output: PAID,
        refusal: gone,
        describeRefusal: () => 'That card is gone.',
        check: async (input, tx) => {
          const kept = await cards.list(tx.wired);

          return kept.some((card) => card.ref === input.card)
            ? undefined
            : refuse({ kind: 'no-card' as const });
        },
        impact: () => ({ ...inside, destinations: [{ kind: 'host', id: 'shop.test' }] }),
        describe: () => ({ sentence: 'Pay with the card.', fields: [] }),
        apply: (tx, input) => tx.send({ ...input, actionID: tx.action.id }),
        send: {
          intent: FILL,
          retry: { kind: 'never' },
          attempt: (intent, context) =>
            cards.fillPage({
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
      }),
      'purse.forget': kit.operation({
        description: 'Forgets a card for good.',
        input: CARD,
        output: NOTHING,
        refusal: gone,
        describeRefusal: () => 'That card is gone already.',
        impact: () => inside,
        describe: () => ({ sentence: 'Forget a card', fields: [] }),
        apply: async (tx, input) => {
          const withdrawn = await cards.withdraw(tx.wired, input.card);

          if (withdrawn.kind !== 'applied') {
            return refuse({ kind: 'no-card' as const });
          }

          await cards.erase(tx.wired, input.card);

          return done(null);
        },
      }),
    },
  });

  return { feature, cards };
}
