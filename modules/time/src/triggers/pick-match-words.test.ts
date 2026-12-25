import { expect, test } from 'bun:test';
import { pickMatchWords } from './pick-match-words.ts';
import { atMatch, repeatsMatch } from './time-offers.ts';

test('it words one time with its date and zone', () => {
  const match = atMatch.parse({ at: Date.parse('2027-06-02T09:00Z') });

  expect(pickMatchWords(match, 'UTC')).toBe('once on Wed 2 Jun 2027 at 09:00 (UTC)');
});

test.each([
  {
    case: 'a repeat',
    schedule: { repeat: { frequency: 'weekly', byDay: ['mon'], at: ['09:00'] } },
    words: 'every Monday at 09:00 (UTC)',
  },
  {
    case: 'a repeat that skips periods, with its start date',
    schedule: {
      repeat: { frequency: 'daily', interval: 3, starts: '2027-06-07', at: ['09:00'] },
    },
    words: 'every 3 days at 09:00 from Mon 7 Jun 2027 (UTC)',
  },
  {
    case: 'nothing for a start date that the words leave out',
    schedule: { repeat: { frequency: 'daily', starts: '2027-09-01', at: ['09:00'] } },
    words: null,
  },
  {
    case: 'nothing for a weekday and a day of the month that both have to fit',
    schedule: { repeat: { frequency: 'monthly', byDay: ['mon'], byMonthDay: [1], at: ['09:00'] } },
    words: null,
  },
  {
    case: 'nothing for a day of every month beside one that only longer months have',
    schedule: { repeat: { frequency: 'monthly', byMonthDay: [1, 31], at: ['09:00'] } },
    words: null,
  },
  {
    case: 'nothing for two days that only longer months have, of which one can still come',
    schedule: { repeat: { frequency: 'monthly', byMonthDay: [30, 31], at: ['09:00'] } },
    words: null,
  },
  {
    case: 'a day that only longer months have, and that shorter months are skipped',
    schedule: { repeat: { frequency: 'monthly', byMonthDay: [31], at: ['09:00'] } },
    words: 'every month, on day 31 (skipping shorter months) at 09:00 (UTC)',
  },
  {
    case: 'nothing for a repeat that passes over a missed time',
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, catchUp: 'skip' },
    words: null,
  },
])('it gives $case', (row) => {
  expect(pickMatchWords(repeatsMatch.parse({ schedule: row.schedule }), 'UTC')).toBe(row.words);
});
