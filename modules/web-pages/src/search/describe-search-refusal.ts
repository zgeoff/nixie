import { match } from 'ts-pattern';
import type { SearchRefusal } from './search-refusal.ts';

export function describeSearchRefusal(refusal: SearchRefusal): string {
  return match(refusal)
    .with({ kind: 'no-key' }, () => 'Web search has no key. One can be set on the Web search page.')
    .with(
      { kind: 'started-afresh' },
      () =>
        'The session that asked for this search has ended, so the search returns no hits. Search again.',
    )
    .with({ kind: 'rate-limited' }, (told) =>
      formatWith('The search provider wants fewer searches for now.', told.detail),
    )
    .with({ kind: 'refused' }, (told) =>
      formatWith('The search provider refused the search.', told.detail),
    )
    .with({ kind: 'failed' }, (told) =>
      formatWith("The search provider couldn't answer.", told.detail),
    )
    .with({ kind: 'no-answer' }, () => 'The search provider gave no answer.')
    .exhaustive();
}

function formatWith(sentence: string, detail: string | null): string {
  return detail === null ? sentence : `${sentence} It says: ${detail}`;
}
