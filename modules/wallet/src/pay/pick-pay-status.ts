import type { PayLanding } from './types';

export type PayStatus =
  | { readonly status: 'paid' }
  | {
      readonly status: 'unknown';
      readonly reason: 'bank_check_timeout' | 'bank_check_unclear';
    };

// Paid only when the page ends on the origin the card was typed on, with no card field and no bank
// check. A check can fill a whole page on another origin, and so can a receipt, so any other page
// leaves the user to tell from the bank whether the money moved.
export function pickPayStatus(landing: PayLanding): PayStatus {
  if (landing.bankCheck === 'timeout') {
    return { status: 'unknown', reason: 'bank_check_timeout' };
  }

  return landing.hasCardField || !isOnOrigin(landing)
    ? { status: 'unknown', reason: 'bank_check_unclear' }
    : { status: 'paid' };
}

function isOnOrigin(landing: PayLanding): boolean {
  return URL.parse(landing.page.url)?.origin === landing.origin;
}
