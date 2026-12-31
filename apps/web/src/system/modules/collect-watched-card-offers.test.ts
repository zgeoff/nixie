import { expect, test } from 'bun:test';
import { collectWatchedCardOffers } from './collect-watched-card-offers.ts';
import type { WebModule } from './types.ts';

test.each([
  ['places.list' as const, ['places.mark']],
  ['rules.list' as const, []],
  ['threads.list-waits' as const, []],
])('it collects for the operation %p the offers %p', (operation, expected) => {
  const modules: readonly WebModule<string>[] = [
    {
      name: 'places',
      watches: [{ eventKindPrefix: 'places.', operations: ['places.list'] }],
      cardOfferCheck: {
        operation: 'places.mark',
        readStanding: () => Promise.resolve({ isOffered: true, warning: null }),
      },
    },
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list'] }],
    },
    {
      name: 'triggers',
      cardOfferCheck: {
        operation: 'threads.stop-wait',
        readStanding: () => Promise.resolve({ isOffered: true, warning: null }),
      },
    },
  ];

  expect(collectWatchedCardOffers(modules, operation)).toStrictEqual(expected);
});
