import { defineFeature, done } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { Card, Cards } from '../types.ts';

// The cards that nixie holds, which outlive a crash as the store does. A test changes one in place.
export type HeldCards = Map<string, Card>;

// Keeps cards with the real secrets service, in place of the feature that keeps yours. onSeal runs as a
// payment takes the closed parts of a card, just before it notes that it is about to type them.
export function buildPurse(held: HeldCards, onSeal: () => void) {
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
            parts: {
              number: { hide: 'as-text' },
              expiry: { hide: 'never' },
              code: { hide: 'as-lone-digits' },
            },
            whileTyped: 'hold-tab',
          },
        },
      }),
    },
  });

  const kept = kit.uses.cards;

  const cards: Cards = {
    entryType: 'purse.card',
    groupType: 'purse.group',
    readCard: (_wired, entryID) => Promise.resolve(held.get(entryID) ?? null),
    listCards: () => Promise.resolve([...held.values()]),
    seal: (card) => {
      const [ref] = card.refs;

      invariant(ref !== undefined, 'a card keeps one secret');
      onSeal();

      return {
        number: kept.seal(ref, 'number'),
        expiry: kept.seal(ref, 'expiry'),
        expiryMonth: kept.seal(ref, 'expiry', 'month'),
        expiryYear: kept.seal(ref, 'expiry', 'year'),
        code: kept.seal(ref, 'code'),
      };
    },
  };

  const label = z.object({ label: z.string() });
  const cardRefs = z.array(z.string());
  const added = z.object({ refs: cardRefs });

  const feature = kit.feature({
    operations: {
      'purse.add': kit.operation({
        description: 'Keeps a card.',
        input: label,
        output: added,
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Keep a card', fields: [] }),
        apply: async (tx, input) => {
          const value = JSON.stringify({
            number: '4242424242424242',
            expiry: '04/29',
            code: '737',
          });

          const card = await kept.put(tx, { value, label: input.label });

          return done({ refs: [card.ref] });
        },
      }),
    },
  });

  return { feature, cards };
}
