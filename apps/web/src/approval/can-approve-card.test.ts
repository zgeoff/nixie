import { expect, test } from 'bun:test';
import { canApproveCard } from './can-approve-card.ts';

test.each([
  [{}, true],
  [{ canApprove: false as const }, false],
])('it reads a card with %p as approvable: %p', (flag, expected) => {
  const card = {
    sentence: 'Forget the note “Bean poles”',
    fields: [],
    approveLabel: 'Forget note',
    ...flag,
  };

  expect(canApproveCard(card)).toBe(expected);
});
