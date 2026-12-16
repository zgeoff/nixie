import { expect, test } from 'bun:test';
import { pickUnconfirmedReason } from './pick-unconfirmed-reason';

test.each([
  {
    stoppedAt: 'typing',
    says: 'the fill stopped after it began typing the card and before it pressed pay, so the page may have sent the card details on its own',
  },
  {
    stoppedAt: 'click',
    says: 'the page changed as the fill pressed pay, so the fill cancelled the press and never pressed again. The page may still have taken the card details',
  },
  {
    stoppedAt: 'after_click',
    says: 'the fill pressed pay, or was pressing it, and could not read the page after, so the payment may have gone through',
  },
] as const)('it says where a fill that stopped at $stoppedAt stopped', (row) => {
  expect(pickUnconfirmedReason(row.stoppedAt)).toBe(row.says);
});
