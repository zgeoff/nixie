import { expect, test } from 'bun:test';
import { pickMissedRuns } from './pick-missed-runs.ts';
import type { MissedRuns } from './pick-missed-runs.ts';

interface MissedRunsCase {
  readonly given: unknown;
  readonly afterAt: string;
  readonly expected: MissedRuns;
}

test.each<[string, MissedRunsCase]>([
  [
    'a one-shot that fell due since the time it counts from runs once',
    {
      given: { at: '2026-03-01T18:00:00+11:00' },
      afterAt: '2026-03-01T12:00:00+11:00',
      expected: { kind: 'catch-up', dueSlots: 1 },
    },
  ],
  [
    'a one-shot still ahead has no due slot',
    {
      given: { at: '2026-03-02T09:00:00+11:00' },
      afterAt: '2026-03-01T12:00:00+11:00',
      expected: { kind: 'none' },
    },
  ],
  [
    'a one-shot before the time it counts from is unscheduled',
    {
      given: { at: '2026-03-01T09:00:00+11:00' },
      afterAt: '2026-03-01T12:00:00+11:00',
      expected: { kind: 'unscheduled' },
    },
  ],
  [
    'a repeat whose newest due slot is recent catches up once for all its due slots',
    {
      given: {
        schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'owner', catchUp: 'once' },
      },
      afterAt: '2026-02-27T12:00:00+11:00',
      expected: { kind: 'catch-up', dueSlots: 3 },
    },
  ],
  [
    'a repeat with catch-up off skips its due slots',
    {
      given: {
        schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'owner', catchUp: 'skip' },
      },
      afterAt: '2026-02-27T12:00:00+11:00',
      expected: { kind: 'skip', dueSlots: 3, reason: 'catch-up-off' },
    },
  ],
  [
    'a repeat whose newest due slot is more than half its interval old skips its due slots',
    {
      given: {
        schedule: { repeat: { frequency: 'daily', at: ['18:00'] }, zone: 'owner', catchUp: 'once' },
      },
      afterAt: '2026-02-27T12:00:00+11:00',
      expected: { kind: 'skip', dueSlots: 3, reason: 'too-late' },
    },
  ],
  [
    'a trigger no job can be scheduled with is unscheduled',
    { given: {}, afterAt: '2026-03-01T12:00:00+11:00', expected: { kind: 'unscheduled' } },
  ],
])('it reports that %s', (_title, row) => {
  expect(
    pickMissedRuns({
      jobID: 'job-1',
      given: row.given,
      afterMs: Date.parse(row.afterAt),
      nowMs: Date.parse('2026-03-02T08:00:00+11:00'),
      ownerZone: 'Australia/Sydney',
    }),
  ).toStrictEqual(row.expected);
});
