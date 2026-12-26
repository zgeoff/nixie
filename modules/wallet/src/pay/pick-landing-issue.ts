import type { Landing } from '../types.ts';

// Why nobody can tell whether a payment that was pressed went through, or null when it did. It did only
// when the page ends on the shop's site with no card field and no bank's check left. A check can fill a
// whole page on another site, and so can a receipt, so any other page leaves you to ask your bank.
export function pickLandingIssue(
  landing: Pick<Landing, 'bankCheck' | 'hasCardField' | 'origin'>,
  shopOrigin: string,
): string | null {
  if (landing.bankCheck === 'timeout') {
    return "The bank's check stayed open for 5 minutes, so your bank may still be asking you to confirm it";
  }

  if (landing.hasCardField) {
    return 'The page still asks for a card after pay was pressed, so nobody can tell whether the payment went through';
  }

  return landing.origin === shopOrigin
    ? null
    : "The page left the shop's site after pay was pressed, so nobody can tell whether the payment went through";
}
