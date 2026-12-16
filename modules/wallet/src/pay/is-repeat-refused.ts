import type { AllowedBy } from '../record/allowed-by-schema';

export interface RepeatFacts {
  // the log sequence of the newest matching unconfirmed purchase, or null for none
  readonly repeatedSequence: number | null;
  readonly allowedBy: AllowedBy;

  // the log sequence of the call record, written just after the wallet prepared the call, or null
  // for an action queued with none
  readonly callSequence: number | null;
}

// Whether a payment must not fill because an earlier matching purchase is unconfirmed. A rule or a
// lift never weighed that purchase, because a call that sees one always asks. An approval weighed
// it only when the purchase was already unconfirmed as the wallet prepared the call that asked.
export function isRepeatRefused(facts: RepeatFacts): boolean {
  if (facts.repeatedSequence === null) {
    return false;
  }

  return (
    facts.allowedBy.kind !== 'approval' ||
    facts.callSequence === null ||
    facts.repeatedSequence > facts.callSequence
  );
}
