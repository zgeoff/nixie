import { pickPayStatus } from './pick-pay-status';
import type { PayLanding } from './types';

// Why nobody knows whether a submitted payment went through, or null when it did. The attempt ends
// as an unknown outcome for the user to answer, because only the bank's side says whether the money
// moved.
export function pickPayAmbiguity(landing: PayLanding): string | null {
  const status = pickPayStatus(landing);

  if (status.status === 'paid') {
    return null;
  }

  if (status.reason === 'bank_check_timeout') {
    return 'the bank’s check stayed open past the wait, so nobody knows whether the payment went through';
  }

  return landing.hasCardField
    ? 'the page still asks for a card after the submit, so nobody knows whether the payment went through'
    : 'the page left the shop’s site after the submit, where a bank’s check may still be open, so nobody knows whether the payment went through';
}
