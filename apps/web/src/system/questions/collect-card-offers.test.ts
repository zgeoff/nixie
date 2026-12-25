import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { collectCardOffers } from './collect-card-offers.ts';

test('it gives each whole offer as nixie made it, and drops one with a part missing', () => {
  const offer = {
    label: 'Mark shop.example known',
    operation: 'rules.end-mandate' as const,
    input: { mandate: 'man_4k2' },
  };

  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      reason: { text: '', credits: [], detail: { offers: [offer, { label: 'No operation' }] } },
      sendID: null,
    },
  });

  expect(collectCardOffers(question)).toStrictEqual([offer]);
});

test('it gives none for a card that takes no approval', () => {
  const question = buildMockQuestion({
    choices: [{ choice: 'reject', label: 'Reject' }],
    reason: {
      kind: 'ruling',
      reason: {
        text: '',
        credits: [],
        detail: { offers: [{ label: 'Mark it', operation: 'rules.end-mandate', input: {} }] },
      },
      sendID: null,
    },
  });

  expect(collectCardOffers(question)).toStrictEqual([]);
});
