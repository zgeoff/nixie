import { expect, test } from 'bun:test';
import { pickUnconfirmedReason } from './pick-unconfirmed-reason';

test.each([
  {
    stoppedAt: 'typing',
    says: 'the fill stopped while typing the card, before it pressed pay, so the page may have sent the card details on its own',
  },
  {
    stoppedAt: 'click',
    says: 'the card was typed, and the page changed as the fill pressed pay, so the fill held the press back. The page may still have sent the card details on its own',
  },
  {
    stoppedAt: 'after_click',
    says: 'the fill pressed pay and then could not read the page, so the payment may have gone through',
  },
] as const)('it says where a fill that stopped at $stoppedAt stopped', (row) => {
  expect(pickUnconfirmedReason(row.stoppedAt)).toBe(row.says);
});
