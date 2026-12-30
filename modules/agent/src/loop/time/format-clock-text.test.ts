import { expect, test } from 'bun:test';
import { formatClockText } from './format-clock-text.ts';

test.each([
  { afterMs: 1, text: '1 millisecond has passed.' },
  { afterMs: 500, text: '500 milliseconds have passed.' },
  { afterMs: 1000, text: '1 second has passed.' },
  { afterMs: 60_000, text: '1 minute has passed.' },
  { afterMs: 90_000, text: '1 minute and 30 seconds have passed.' },
  { afterMs: 900_000, text: '15 minutes have passed.' },
  { afterMs: 3_600_000, text: '1 hour has passed.' },
  { afterMs: 86_400_000, text: '1 day has passed.' },
])('it describes the configured wait of $afterMs milliseconds', (row) => {
  expect(formatClockText(row.afterMs)).toBe(row.text);
});
