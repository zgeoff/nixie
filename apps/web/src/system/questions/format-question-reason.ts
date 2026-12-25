import { match } from 'ts-pattern';
import type { Question } from './types.ts';

// Why nixie asks, from the rule's own words or the send it lost track of. An unknown send never
// reads as sent. It ends with no full stop, which the card adds.
export function formatQuestionReason(reason: Question['reason']): string {
  return match(reason)
    .with({ kind: 'ruling' }, (ruling) =>
      ruling.reason.text === ''
        ? 'A rule asks you first'
        : ruling.reason.text.replace(/(?<!\.)\.$/u, ''),
    )
    .with(
      { kind: 'unknown-send' },
      (unknown) =>
        `Whether this went through is unknown after ${unknown.attempts} ${unknown.attempts === 1 ? 'try' : 'tries'}: ${pickWhy(unknown.why)}. Check before you send it again`,
    )
    .exhaustive();
}

type UnknownReason = Extract<Question['reason'], { readonly kind: 'unknown-send' }>['why'];

function pickWhy(why: UnknownReason): string {
  return match(why)
    .with('unknown-streak', () => 'nixie got no answer several times in a row')
    .with('no-retry', () => 'nixie got no answer, and sending it again could do it twice')
    .with(
      'key-expired',
      () => 'the service no longer remembers the first try, so another could do it twice',
    )
    .with('probe-unknown', () => 'nixie checked, and could not tell')
    .with('retries-exhausted', () => 'nixie ran out of tries')
    .with('intent-missing', () => 'nixie can no longer read what it sent')
    .with('attempt-closed', () => 'the question about the last try closed with no answer')
    .with('operation-gone', () => 'nixie no longer has what sent it')
    .with('refused', () => 'one try got no answer, and a later one was refused')
    .with('restored', () => 'nixie came back from a copy, which may not know of every try')
    .exhaustive();
}
