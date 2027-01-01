import { expect, test } from 'bun:test';
import { formatHeartbeatText } from './format-heartbeat-text.ts';

test.each([
  { afterMs: 1, passed: '1 millisecond has passed.' },
  { afterMs: 500, passed: '500 milliseconds have passed.' },
  { afterMs: 1000, passed: '1 second has passed.' },
  { afterMs: 60_000, passed: '1 minute has passed.' },
  { afterMs: 90_000, passed: '1 minute and 30 seconds have passed.' },
  { afterMs: 900_000, passed: '15 minutes have passed.' },
  { afterMs: 3_600_000, passed: '1 hour has passed.' },
  { afterMs: 86_400_000, passed: '1 day has passed.' },
])('it says that $afterMs milliseconds passed and that the turn is free', (row) => {
  expect(formatHeartbeatText(row.afterMs)).toBe(
    `${row.passed} This turn is your own. You can use it however you like, including ending it silently.`,
  );
});
