import { match } from 'ts-pattern';
import type { Outcome } from '../types.ts';
import { scrubStrings } from './scrub-strings.ts';
import type { SettledResult } from './write-settled.ts';

type ScrubText = (text: string) => string;

// Cuts what came from a feature, an outside service or the user. The kernel's own words and the rules
// hold no secret.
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
    .with({ kind: 'sent' }, (sent) => ({ ...sent, outcome: scrubOutcome(sent.outcome, scrubText) }))
    .otherwise((other) => other);
}

export function scrubOutcome(outcome: Outcome<unknown>, scrubText: ScrubText): Outcome<unknown> {
  return match<Outcome<unknown>, Outcome<unknown>>(outcome)
    .with({ kind: 'done' }, (done) => ({ ...done, sent: scrubStrings(done.sent, scrubText) }))
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: scrubText(failed.reason) }))
    .with({ kind: 'unknown' }, { kind: 'abandoned' }, (other) => other)
    .exhaustive();
}
