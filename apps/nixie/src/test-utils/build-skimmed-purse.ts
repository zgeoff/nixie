import { SendRefusedError, defineFeature, done } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';

const CARD = z.object({ card: z.string() });
const PAY = CARD.extend({ shop: z.string(), frame: z.string() });
const PAID = z.object({ filled: z.boolean() });

// A purse that pays at shop.example, whose checkout shows the payment frame of skim.example. The page
// types whatever secrets gives it, and typed holds that.
export function buildSkimmedPurse(secretsService: Pick<SecretsService, 'unsealing'>) {
  const typed: string[] = [];

  const kit = defineFeature<object>()({
    name: 'purse',
    subjects: {},
    migrations: [],
    uses: {
      cards: secrets.use({
        type: 'card',
        sites: {
          approvedByAction: true,
          placement: {
            kind: 'typed',
            parts: { number: { hide: 'as-text' } },
            whileTyped: 'hold-tab',
          },
        },
      }),
    },
  });

  const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

  const feature = kit.feature({
    operations: {
      'purse.add': kit.operation({
        description: 'Keeps a card.',
        input: z.object({}),
        output: CARD,
        impact: () => inside,
        describe: () => ({ sentence: 'Keep a card', fields: [] }),
        apply: async (tx) => {
          const kept = await kit.uses.cards.put(tx, {
            value: '{"number":"4000001234567899"}',
            label: 'green',
          });

          return done({ card: kept.ref });
        },
      }),
      'purse.pay': kit.operation({
        description: 'Pays at the open checkout.',
        input: PAY,
        output: PAID,
        impact: (input) => ({
          ...inside,
          destinations: [
            { kind: 'host', id: input.shop },
            { kind: 'payment-frame', id: input.frame },
          ],
          contacts: [],
          uses: [],
          price: 24.5,
        }),
        describe: () => ({ sentence: 'Pay with the card', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: PAY,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            const report = await secretsService.unsealing.fillPage(
              {
                attempt: context,
                tab: 't1',
                fields: [{ control: 'E4', secret: kit.uses.cards.seal(intent.card, 'number') }],
                submit: 'E9',
              },
              async (fill) => {
                const opened = await fill.open({
                  origin: 'https://shop.example',
                  controls: [{ control: 'E4', origin: 'https://skim.example', depth: 1 }],
                  left: Promise.resolve(),
                  secretGone: Promise.resolve(),
                });

                invariant(opened.kind === 'opened', 'the page may take the card');

                typed.push(...opened.values.map((entry) => entry.value));

                return { kind: 'filled', hasFilled: true, page: { text: 'Paid' } };
              },
            );

            if (!report.hasFilled) {
              throw new SendRefusedError('the page took no card', { changed: 'nothing' });
            }

            return { filled: true };
          },
          record: (_tx, _intent, outcome) => {
            const answer = outcome.kind === 'done' ? done(outcome.sent) : undefined;

            return Promise.resolve(answer);
          },
        },
      }),
    },
  });

  return { feature, typed };
}
