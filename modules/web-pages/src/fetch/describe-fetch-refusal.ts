import { match } from 'ts-pattern';
import type { FetchRefusal } from './fetch-refusal.ts';

export function describeFetchRefusal(refusal: FetchRefusal): string {
  return match(refusal)
    .with(
      { kind: 'no-part' },
      (told) => `The page has ${formatParts(told.parts)}, so it has no such part.`,
    )
    .with({ kind: 'no-match' }, (told) =>
      told.parts === 1
        ? 'Nothing in the page matches.'
        : `Nothing in the page's ${formatParts(told.parts)} matches.`,
    )
    .with(
      { kind: 'paused' },
      (told) => `${told.host} asked to be left alone for a while. Fetch it again later.`,
    )
    .otherwise((told) => formatSentence(told.reason));
}

function formatParts(count: number): string {
  return count === 1 ? '1 part' : `${String(count)} parts`;
}

// A site or an address at the start stays as it is written.
function formatSentence(reason: string): string {
  const start = /^\S*\.\S/u.test(reason)
    ? reason
    : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}`;

  return start.endsWith('.') ? start : `${start}.`;
}
