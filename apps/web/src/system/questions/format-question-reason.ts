import { match } from 'ts-pattern';
import { pickField } from '../utils/pick-field.ts';
import type { Question } from './types.ts';

// Why nixie asks, from the rule's own words or the send it lost track of, as whole sentences. An unknown
// send never reads as sent.
export function formatQuestionReason(reason: Question['reason']): string {
  return match(reason)
    .with({ kind: 'ruling' }, (ruling) => {
      const held = pickField(ruling.reason.detail, 'held');

      if (pickField(held, 'by') === 'no-rule') {
        return 'No rule allows this action yet.';
      }

      return ruling.reason.text === '' ? 'A rule asks you first.' : addFullStop(ruling.reason.text);
    })
    .with(
      { kind: 'unknown-send' },
      (unknown) =>
        `Whether this went through is unknown after ${unknown.attempts} ${unknown.attempts === 1 ? 'try' : 'tries'}: ${pickWhy(unknown.why)}. Check before you send it again.`,
    )
    .exhaustive();
}

// A question of an attempt already ends in a question mark.
function addFullStop(words: string): string {
  return /[.!?]$/u.test(words) ? words : `${words}.`;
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
