import type { ActionAttempt } from '@heynixie/connectors/connector';
import { createShortID } from '@heynixie/db/database';
import type { EntryFacts } from '@heynixie/vault';
import type { PayArguments } from './pay-arguments';
import type { PayAction } from './read-pay-action';
import type { PayExpectation } from './types';
import type { SubmittingPurchase } from './write-purchase-submitting';

export interface SubmittingFacts {
  readonly attempt: ActionAttempt;
  readonly expectation: PayExpectation;
  readonly entry: EntryFacts;
  readonly args: PayArguments;
  readonly action: PayAction;
  readonly now: number;
}

export function buildSubmitting(facts: SubmittingFacts): SubmittingPurchase {
  return {
    actionID: facts.attempt.actionID,
    attempt: facts.attempt.attempt,
    purchase: createShortID(),
    submittedAt: facts.now,
    amountMicros: facts.expectation.amountMicros,
    currency: facts.expectation.currency,
    pageTotalMicros: facts.expectation.pageTotalMicros,
    chargedMicros: facts.expectation.chargedMicros,
    rate: facts.expectation.rate,
    merchant: facts.expectation.merchant,
    allowedBy: facts.action.allowedBy,
    origin: facts.action.origin,
    card: facts.entry.fingerprint ?? '',
    repeats: facts.args.repeats ?? null,
  };
}
