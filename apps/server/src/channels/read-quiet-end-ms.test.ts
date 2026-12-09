import { expect, test } from 'bun:test';
import { readQuietEndMs } from './read-quiet-end-ms';

test.each([
  {
    name: 'the end of the quiet hours at 23:30 in the user zone',
    nowMs: Date.parse('2026-03-10T23:30:00Z'),
    endMs: Date.parse('2026-03-11T07:00:00Z'),
  },
  {
    name: 'null at 12:00, outside the quiet hours',
    nowMs: Date.parse('2026-03-10T12:00:00Z'),
    endMs: null,
  },
])('it reads $name', async (row) => {
  const endMs = await readQuietEndMs(
    {
      quietHours: { start: '22:00', end: '07:00' },
      readZone: () => Promise.resolve('UTC'),
    },
    row.nowMs,
  );

  expect(endMs).toBe(row.endMs);
});

test('it reads null when the config sets no quiet hours', async () => {
  const endMs = await readQuietEndMs(
    { quietHours: undefined, readZone: () => Promise.resolve('UTC') },
    Date.parse('2026-03-10T23:30:00Z'),
  );

  expect(endMs).toBeNull();
});
