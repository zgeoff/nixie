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
      numbers: buildPart('number', 'number'),
      expiries: buildPart('expiry', 'expiry'),
      codes: buildPart('code', 'security-code'),
    },
  });

  const kept = kit.uses;

  const cards: Cards = {
    entryType: 'purse.card',
    groupType: 'purse.group',
    readCard: (_wired, entryID) => Promise.resolve(held.get(entryID) ?? null),
    listCards: () => Promise.resolve([...held.values()]),
    seal: (card) => {
      const [number, expiry, code] = card.refs;

      invariant(
        number !== undefined && expiry !== undefined && code !== undefined,
        'a card has three parts',
      );

      onSeal();

      return {
        number: kept.numbers.seal(number),
        expiry: kept.expiries.seal(expiry),
        code: kept.codes.seal(code),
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
          const name = input.label;

          const number = await kept.numbers.put(tx, { value: '4242424242424242', label: name });
          const expiry = await kept.expiries.put(tx, { value: '04/29', label: name });
          const code = await kept.codes.put(tx, { value: '737', label: name });

          return done({ refs: [number.ref, expiry.ref, code.ref] });
        },
      }),
    },
  });

  return { feature, cards };
}

function buildPart(type: string, cardPart: 'expiry' | 'number' | 'security-code') {
  return secrets.use({
    type,
    sites: { approvedByAction: true, placement: { kind: 'typed', cardPart } },
  });
}
