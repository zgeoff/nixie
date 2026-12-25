import { match } from 'ts-pattern';
import { formatDay } from '../utils/format-day.ts';
import type { SearchRefusal } from './search-refusal.ts';

// The conversation shows the words of no-room to the user as they are.
export function describeSearchRefusal(refusal: SearchRefusal): string {
  return match(refusal)
    .with({ kind: 'no-key' }, () => 'Web search has no key. One can be set on the Web search page.')
    .with(
      { kind: 'day-used' },
      (told) =>
        `Web search has made as many searches as it may today. It works again on ${formatDay(told.startsAgain, told.today)}.`,
    )
    .with({ kind: 'no-room' }, formatNoRoom)
    .with(
      { kind: 'started-afresh' },
      () =>
        'The conversation started afresh, or the call ended, while the search was out. Search again.',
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

function formatNoRoom(told: Extract<SearchRefusal, { kind: 'no-room' }>): string {
  return told.resetsOn === null
    ? "nixie can't read the allowance of web.search. The Spending page says what to do."
    : `budget reached: web.search-${told.period}. ${formatReset(told.period, told.resetsOn)}`;
}

function formatReset(period: 'day' | 'week' | 'month', resetsOn: string): string {
  return match(period)
    .with('day', () => 'Resets at midnight.')
    .with('week', () => 'Resets on Monday.')
    .with('month', () => `Resets on ${formatMonthDay(resetsOn)}.`)
    .exhaustive();
}

// A date such as 2026-12-01 as December 1.
function formatMonthDay(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(Date.parse(`${date}T00:00:00Z`));
}

function formatWith(sentence: string, detail: string | null): string {
  return detail === null ? sentence : `${sentence} It says: ${detail}`;
}
