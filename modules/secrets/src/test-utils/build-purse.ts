import { SendRefusedError, defineFeature, done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { secrets } from '../service/secrets.ts';
import type { StandInFill } from './create-stand-in-browser.ts';

const CARD = z.object({ card: z.string() });
const PAY = CARD.extend({ tab: z.string(), total: z.number() });
const PAID = z.object({ page: z.string() });
const NEW = z.object({ value: z.string(), label: z.string() });
const NAMES = z.array(z.string().nullable());
const NOTHING = z.null();
const gone = z.object({ kind: z.literal('no-card') });
const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

// Keeps the user's cards, and pays with one at an open checkout. It never sees a card.
export function buildPurse(fill: StandInFill) {
  const kit = defineFeature<object>()({
    name: 'purse',
    subjects: {},
    migrations: [],
    uses: {
      cards: secrets.use({
        type: 'card',
        sites: {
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
          const addedCard = await cards.put(tx, input);

          return done({ card: addedCard.ref });
        },
      }),
      'purse.list': kit.operation({
        description: 'Lists the names of the cards.',
        input: z.object({}),
        output: NAMES,
        impact: () => ({ ...inside, changesData: false }),
        describe: () => ({ sentence: 'List the cards', fields: [] }),
        apply: async (tx) => {
          const list = await cards.list(tx);

          const names = list.kept.map((card) => card.label);

          return done(names);
        },
      }),
      'purse.pay': kit.operation({
        description: 'Pays at an open checkout.',
        input: PAY,
        output: PAID,
        refusal: gone,
        describeRefusal: () => 'That card is gone.',
        check: async (input, tx) => {
          const list = await cards.list(tx);

          return list.kept.some((card) => card.ref === input.card)
            ? undefined
            : refuse({ kind: 'no-card' as const });
        },
        impact: (input) => ({
          ...inside,
          destinations: [{ kind: 'host', id: 'shop.test' }],
          price: input.total,
          uses: [],
        }),
        describe: () => ({ sentence: 'Pay with the card.', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: PAY,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            const report = await fill({
              attempt: context,
              tab: intent.tab,
              fields: [{ control: 'E4', secret: cards.seal(intent.card) }],
              submit: 'E9',
            });

            if (!report.hasFilled) {
              throw new SendRefusedError(`the page stopped the payment at its ${report.at.kind}`, {
                changed: 'nothing',
              });
            }

            if (report.kind === 'stopped') {
              throw new Error('the card was typed, and the payment may have gone out');
            }

            return report.page.text;
          },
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
          const isRemoved = await cards.remove(tx, input.card);

          return isRemoved ? done(null) : refuse({ kind: 'no-card' as const });
        },
      }),
    },
  });

  return { feature, cards };
}
