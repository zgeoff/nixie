import { match } from 'ts-pattern';
import type { Question } from './types.ts';

// Why nixie asks, from the rule's own words, the send it lost track of, or the service's reason for
// turning a send down. An unknown send never reads as sent, and a refused one never as unknown.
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
    .with(
      { kind: 'refused-send' },
      (refused) =>
        `The service turned this down ${refused.attempts} ${refused.attempts === 1 ? 'time' : 'times'}, so nothing went out. Its last reason: ${refused.refusal.replace(/\.$/u, '')}`,
    )
    .exhaustive();
}
