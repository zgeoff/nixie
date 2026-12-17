import { expect, test } from 'bun:test';
import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import type { Trigger } from '../schedule/types.ts';
import { toTriggerJson } from './to-trigger-json.ts';

test.each<[string, Trigger]>([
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
    'a v1 schedule with a window and quiet time',
    {
      schedule: {
        every: 'day',
        window: { from: '08:00', until: '20:00' },
        idleMinutes: 15,
        zone: 'owner',
        catchUp: 'once',
      },
    },
  ],
])('it writes %s as JSON that parses back to the same trigger', (_, trigger) => {
  expect(parseTrigger(toTriggerJson(trigger))).toStrictEqual({ kind: 'valid', input: trigger });
});
