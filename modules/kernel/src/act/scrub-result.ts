import { P, match } from 'ts-pattern';
import type { FinalOutcome } from '../sends/types.ts';
import { scrubStrings } from './scrub-strings.ts';
import type { SettledResult } from './write-settled.ts';

type ScrubText = (text: string) => string;

// Cuts known secrets from what came from a feature, an outside service or the user. The kernel's own
// words and the rulings hold no secret.
export function scrubResult(result: SettledResult, scrubText: ScrubText): SettledResult {
  return match(result)
    .returnType<SettledResult>()
    .with({ kind: 'done' }, (done) => ({ ...done, value: scrubStrings(done.value, scrubText) }))
    .with({ kind: 'refused' }, (refused) => ({
      ...refused,
      refusal: scrubStrings(refused.refusal, scrubText),
      ...(refused.sentence === undefined ? {} : { sentence: scrubText(refused.sentence) }),
    }))
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: scrubText(failed.reason) }))
    .with({ kind: 'sent' }, (sent) => ({
      ...sent,
      outcome:
        sent.outcome.kind === 'unknown' ? sent.outcome : scrubOutcome(sent.outcome, scrubText),
    }))
    .with(
      {
        kind: P.union('denied', 'rejected', 'asked', 'withdrawn', 'expired', 'sending', 'revoked'),
      },
      (other) => other,
    )
    .exhaustive();
}

export function scrubOutcome(
  outcome: FinalOutcome<unknown>,
  scrubText: ScrubText,
): FinalOutcome<unknown> {
  return match<FinalOutcome<unknown>, FinalOutcome<unknown>>(outcome)
    .with({ kind: 'done' }, (done) => ({ ...done, sent: scrubStrings(done.sent, scrubText) }))
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: scrubText(failed.reason) }))
    .with({ kind: 'abandoned' }, (abandoned) => abandoned)
    .exhaustive();
}
