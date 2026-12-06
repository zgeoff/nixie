import { expect, test } from 'bun:test';
import { dateTimeText } from './date-time-text';

test.each([
  { text: '2026-12-01T00:00:00Z', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01t00:00:00z', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01 00:00:00Z', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01\t00:00:00Z', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01T05:00:00+05', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01T05:30:00+0530', utc: '2026-12-01T00:00:00.000Z' },
  { text: '2026-12-01T00:00:00.25-02:00', utc: '2026-12-01T02:00:00.250Z' },
  { text: '2026-12-31T23:59:60Z', utc: '2026-12-31T23:59:59.000Z' },
])('it parses the date-time $text to a text that Date.parse reads', (row) => {
  const parsed = dateTimeText().parse(row.text);

  expect(new Date(Date.parse(parsed)).toISOString()).toBe(row.utc);
});
