import type { QuietMatch } from './quiet-match.ts';

const DAYS = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
} as const;

// A quiet window in words, such as "once the conversation is quiet for 30 minutes, between 01:00 and
// 05:00 on Monday and Friday". Its times are local, so they need no zone.
export function formatQuiet(match: QuietMatch): string {
  const minutes = match.quietMinutes === 1 ? '1 minute' : `${String(match.quietMinutes)} minutes`;
  const days = (match.byDay ?? []).map((day) => DAYS[day]);
  const on = days.length === 0 ? '' : ` on ${new Intl.ListFormat('en-GB').format(days)}`;

  return `once the conversation is quiet for ${minutes}, between ${match.from} and ${match.to}${on}`;
}
