import { expect, test } from 'bun:test';
import { formatQuiet } from './format-quiet.ts';
import type { QuietMatch } from './quiet-match.ts';

test.each<{ name: string; match: QuietMatch; words: string }>([
  {
    name: 'every day',
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    words: 'once the conversation is quiet for 30 minutes, between 01:00 and 05:00',
  },
  {
    name: 'some days',
    match: { from: '01:00', to: '05:00', quietMinutes: 1, byDay: ['mon', 'fri'] },
    words:
      'once the conversation is quiet for 1 minute, between 01:00 and 05:00 on Monday and Friday',
  },
])('it words a quiet window for $name', (row) => {
  expect(formatQuiet(row.match)).toBe(row.words);
});
