import { expect, test } from 'bun:test';
import { buildOfferedAsk } from './build-offered-ask.ts';

test('it puts the offers beside what the card already shows', () => {
  const offer = { label: 'Mark shop.example known', operation: 'places.mark', input: null };

  const asked = buildOfferedAsk(
    {
      kind: 'ask',
      reason: { text: 'no rule allows it', credits: [], detail: { held: 'no-rule' } },
    },
    [offer],
  );

  expect(asked).toStrictEqual({
    kind: 'ask',
    reason: {
      text: 'no rule allows it',
      credits: [],
      detail: { held: 'no-rule', offers: [offer] },
    },
  });
});

test('it leaves the card as it was when there is nothing to offer', () => {
  const asked = { kind: 'ask', reason: { text: 'no rule allows it', credits: [] } } as const;

  expect(buildOfferedAsk(asked, [])).toBe(asked);
});
