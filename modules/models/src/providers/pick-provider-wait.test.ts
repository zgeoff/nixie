import { expect, test } from 'bun:test';
import { pickProviderWait } from './pick-provider-wait.ts';

test.each([
  {
    title: 'nothing for a key with no last day',
    state: 'connected' as const,
    lastDay: null,
    wait: { sinceMs: null, nextAtMs: null, level: 'alert' as const },
  },
  {
    title: 'when to look again for a last day that is 15 days away',
    state: 'connected' as const,
    lastDay: '2027-03-16',
    wait: { sinceMs: null, nextAtMs: Date.parse('2027-03-02T00:00:00Z'), level: 'alert' as const },
  },
  {
    title: 'a last day within 14 days',
    state: 'connected' as const,
    lastDay: '2027-03-15',
    wait: { sinceMs: Date.parse('2027-03-01T00:00:00Z'), nextAtMs: null, level: 'alert' as const },
  },
  {
    title: 'a last day that has passed, while the key still works',
    state: 'connected' as const,
    lastDay: '2027-02-20',
    wait: { sinceMs: Date.parse('2027-02-06T00:00:00Z'), nextAtMs: null, level: 'alert' as const },
  },
  {
    title: 'a sign-in that ended',
    state: 'ended' as const,
    lastDay: null,
    wait: { sinceMs: 1000, nextAtMs: null, level: 'alert' as const },
  },
  {
    title: 'a refused key, until nixie tries it again',
    state: 'key-refused' as const,
    lastDay: null,
    wait: { sinceMs: 2000, nextAtMs: 2000 + 3_600_000, level: 'alert' as const },
  },
  {
    title: 'nothing for a provider that the user disconnected',
    state: 'not-connected' as const,
    lastDay: '2027-03-02',
    wait: { sinceMs: null, nextAtMs: null, level: 'alert' as const },
  },
])('it gives $title', (row) => {
  const wait = pickProviderWait(
    {
      state: row.state,
      lastDay: row.lastDay,
      connectedAtMs: 1000,
      refusedAtMs: 2000,
      cappedAtMs: null,
      warnDays: 14,
    },
    Date.parse('2027-03-01T12:00:00Z'),
  );

  expect(wait).toStrictEqual(row.wait);
});
