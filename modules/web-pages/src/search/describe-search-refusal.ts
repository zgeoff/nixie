import { match } from 'ts-pattern';
import { formatDay } from '../utils/format-day.ts';
import type { SearchRefusal } from './search-refusal.ts';

// The conversation shows the words of no-room to the user as they are.
export function describeSearchRefusal(refusal: SearchRefusal): string {
  return match(refusal)
    .with(
      { kind: 'no-key' },
      () => 'Web search has no key. The user sets one on the Web search page.',
    )
    .with(
      { kind: 'day-used' },
      (told) =>
        `Web search has made as many searches as it may today. It works again on ${formatDay(told.startsAgain, told.today)}.`,
    )
    .with({ kind: 'no-room' }, (told) =>
      told.resetsOn === null
        ? "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do."
        : `Web search has stopped until ${formatDay(told.resetsOn, told.today)}, because of its allowance for the ${told.period}. The Spending page says more.`,
    )
    .with(
      { kind: 'started-afresh' },
      () => 'The conversation started afresh while the search was out. Search again.',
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
