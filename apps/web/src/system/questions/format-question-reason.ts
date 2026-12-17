import { match } from 'ts-pattern';
import type { Question } from './types.ts';

// Why nixie asks, from the rule's own words or the send it lost track of. An unknown send never
// reads as sent.
export function formatQuestionReason(reason: Question['reason']): string {
  return match(reason)
    .with({ kind: 'ruling' }, (ruling) =>
      ruling.reason.text === '' ? 'A rule asks you first' : ruling.reason.text,
    )
    .with(
      { kind: 'unknown-send' },
      (unknown) =>
        `Whether this went through is unknown after ${unknown.attempts} ${unknown.attempts === 1 ? 'try' : 'tries'}. Check before you send it again`,
    )
    .exhaustive();
}
