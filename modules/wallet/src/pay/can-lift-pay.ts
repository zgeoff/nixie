import { isSameMoney } from '@heynixie/wire/computer';

export interface LiftFacts {
  // the total the guest read, or null when it found none
  readonly total: string | null;
  readonly declared: { readonly value: string; readonly currency: string };
  readonly isCardLocked: boolean;
  readonly isRepeating: boolean;
}

// Whether a lift may pass the purchase. A lift needs the page to show the amount the assistant
// declared, and passes neither a purchase on a locked card nor one that repeats.
export function canLiftPay(facts: LiftFacts): boolean {
  if (facts.total === null || facts.isCardLocked || facts.isRepeating) {
    return false;
  }

  return isSameMoney(facts.total, facts.declared);
}
