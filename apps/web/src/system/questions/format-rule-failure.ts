import { P, match } from 'ts-pattern';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { TapEndError } from '../act/tap-end-error.ts';
import { describeCallError } from '../errors/describe-call-error.ts';

// Why the rule of an approval was not saved. The approval stands, so it never says that nothing
// changed, and the card has no button left to press again.
export function formatRuleFailure(error: unknown): string {
  if (error instanceof NoAnswerError) {
    return 'Approved. nixie did not answer about the rule, so check Rules for it.';
  }

  if (error instanceof TapEndError) {
    return match(error.end)
      .with(
        { kind: 'tap-cancelled' },
        () => 'Approved, but nixie did not save the rule, because you closed the passkey sheet.',
      )
      .with(
        { kind: P.union('no-passkey', 'needs-tap') },
        () => 'Approved, but nixie did not save the rule, because that takes a passkey.',
      )
      .with(
        { kind: P.union('tap-refused', 'lock-closed') },
        () => 'Approved, but nixie did not save the rule, because the passkey did not allow it.',
      )
      .exhaustive();
  }

  const reason = describeCallError(error).replace(', so nothing changed.', '.');

  return `Approved, but nixie did not save the rule. ${reason}`;
}
