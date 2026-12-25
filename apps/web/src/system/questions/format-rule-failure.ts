import { P, match } from 'ts-pattern';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { TapEndError } from '../act/tap-end-error.ts';
import { describeUnfinished } from '../errors/describe-request-error.ts';
import type { UnfinishedResult } from '../types.ts';

const notSaved = 'Approved, but nixie did not save the rule';

// Why the rule of an approval was not saved. The approval stands, so it never says that nothing
// changed, and the card has no button left, so it never says to press again.
export function formatRuleFailure(error: unknown): string {
  if (error instanceof NoAnswerError) {
    return 'Approved. nixie did not answer about the rule, so check Rules for it.';
  }

  if (error instanceof TapEndError) {
    return `${notSaved}, because ${describeTapEnd(error.end)}.`;
  }

  return error instanceof ActionFailureError ? describeRuleResult(error.result) : `${notSaved}.`;
}

function describeTapEnd(end: TapEndError['end']): string {
  return match(end)
    .with({ kind: 'tap-cancelled' }, () => 'you closed the passkey sheet')
    .with({ kind: P.union('no-passkey', 'needs-tap') }, () => 'that takes a passkey')
    .with({ kind: P.union('tap-refused', 'lock-closed') }, () => 'the passkey did not allow it')
    .exhaustive();
}

function describeRuleResult(result: UnfinishedResult): string {
  return match(result)
    .with(
      { kind: P.union('asked', 'denied', 'invalid', 'refused', 'failed') },
      (unfinished) => `${notSaved}. ${describeUnfinished(unfinished)}`,
    )
    .with(
      { kind: 'stopped' },
      () => 'Approved. nixie stopped while it saved the rule, so check Rules for it.',
    )
    .with(
      { kind: P.union('rejected', 'withdrawn', 'expired', 'unreachable', 'revoked', 'sent') },
      () => `${notSaved}.`,
    )
    .exhaustive();
}
