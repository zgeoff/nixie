import { expect, test } from 'bun:test';
import { parseJobTiming } from '../schedule/parse-job-timing.ts';
import type { JobTiming } from '../types.ts';
import { toTimingJSON } from './to-timing-json.ts';

test.each<[string, JobTiming]>([
  ['a one-time job', { at: '2026-03-02T09:00:00+11:00' }],
  [
    'an hourly repeat on some days with hours',
    {
      schedule: {
        repeat: {
          frequency: 'hourly',
          interval: 2,
          byDay: ['mon', { day: 'tue', nth: 1 }],
          starts: '2026-03-02',
        },
        hours: { from: '09:00', until: '17:00' },
        zone: 'Europe/Paris',
        catchUp: 'skip',
      },
    },
  ],
  [
    'a daily repeat that waits for a quiet conversation',
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        hours: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
  ],
])('it writes %s as JSON that parses back to the same timing', (_, timing) => {
  expect(parseJobTiming(toTimingJSON(timing))).toStrictEqual({ kind: 'valid', input: timing });
});
