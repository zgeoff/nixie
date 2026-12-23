import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRepeatContent } from './parse-repeat-content.ts';

test.each([
  {
    schedule: { repeat: { frequency: 'daily' }, zone: 'owner', catchUp: 'once' },
    payload: { bedID: 'b-1' },
  },
  {
    schedule: {
      repeat: {
        frequency: 'monthly',
        interval: 2,
        byDay: ['mon', { day: 'fri', nth: -1 }, { day: 'sun' }],
        byMonthDay: [1],
        byMonth: [3],
        at: ['09:00'],
        starts: '2026-03-02',
      },
      hours: { from: '09:00', until: '17:00' },
      zone: 'Europe/London',
      catchUp: 'skip',
    },
    payload: {},
  },
])('it reads a schedule whole: %j', (stored) => {
  const content: unknown = parseRepeatContent(stored);

  expect(content).toStrictEqual(stored);
});

test('it drops a field it does not know, and keeps the whole of a payload', () => {
  const content = parseRepeatContent({
    schedule: {
      repeat: { frequency: 'daily', stale: true },
      zone: 'owner',
      catchUp: 'once',
      stale: true,
    },
    payload: { stale: true },
    stale: true,
  });

  expect(content).toStrictEqual({
    schedule: { repeat: { frequency: 'daily' }, zone: 'owner', catchUp: 'once' },
    payload: { stale: true },
  });
});

test.each([
  [{ payload: {} }, 'schedule'],
  [
    { schedule: { repeat: { frequency: 'often' }, zone: 'owner', catchUp: 'once' }, payload: {} },
    'schedule.repeat.frequency',
  ],
  [{ schedule: { repeat: { frequency: 'daily' }, catchUp: 'once' }, payload: {} }, 'schedule.zone'],
  [
    { schedule: { repeat: { frequency: 'daily' }, zone: 'owner', catchUp: 'once' }, payload: 7 },
    'payload',
  ],
])('it refuses %j, and names the field', (stored, field) => {
  expect(() => parseRepeatContent(stored)).toThrowWithMessage(
    UnreadableEventError,
    `timers.repeat-set has no usable ${field}`,
  );
});
