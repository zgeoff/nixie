import { expect, test } from 'bun:test';
import { z } from 'zod';
import { scheduleSchema } from './schedule-schema.ts';
import type { Schedule } from './types.ts';

test('it describes each field that a caller may set', () => {
  const schema = z.toJSONSchema(scheduleSchema, { io: 'input' });

  expect(schema).toMatchObject({
    type: 'object',
    description: expect.any(String),
    required: ['repeat'],
    properties: {
      repeat: {
        required: ['frequency'],
        properties: {
          frequency: { description: expect.any(String) },
          interval: { description: expect.any(String) },
          byDay: {
            description: expect.any(String),
            items: {
              anyOf: [
                {},
                {
                  properties: {
                    nth: {
                      description:
                        'Which one of the month, or of the year in a yearly repeat with no byMonth: 1 is the first, -1 the last. Leave it out for every one.',
                    },
                  },
                },
              ],
            },
          },
          byMonthDay: { description: expect.any(String) },
          byMonth: { description: expect.any(String) },
          at: { description: expect.any(String) },
          starts: { description: expect.any(String) },
        },
      },
      hours: { description: expect.any(String) },
      zone: { description: expect.any(String) },
      catchUp: { description: expect.any(String) },
    },
  });
});

test('it says that the last hour counts, how hours pass midnight, and what no hours means', () => {
  expect(scheduleSchema.shape.hours.unwrap().description).toBe(
    'The part of the day it may come in, both times included, such as { "from": "09:00", "until": "17:00" } for an hourly repeat. An until earlier than from runs past midnight. Leave it out for any hour.',
  );
});

test('it reads its own answer again as the same schedule', () => {
  const schedule = scheduleSchema.parse({ repeat: { frequency: 'daily', at: ['09:00'] } });

  expect(scheduleSchema.parse(schedule)).toStrictEqual(schedule);
});

test('it names the field of a value it refuses', () => {
  const read = scheduleSchema.safeParse({ repeat: { frequency: 'daily', at: ['9am'] } });

  expect(read.error?.issues).toMatchObject([
    { path: ['repeat', 'at', 0], message: 'give a time as HH:MM, 24-hour, such as 09:00' },
  ]);
});

test.each([
  { every: 'day', at: '08:30' },
  { every: 'week', on: 'fri', at: '23:59' },
  { every: { minutes: 5 } },
])('it refuses the schedule %j, which has no repeat', (schedule) => {
  expect(scheduleSchema.safeParse(schedule).error?.issues).toPartiallyContain({ path: ['repeat'] });
});

test.each([
  { repeat: { frequency: 'minutely', interval: 30 } },
  { repeat: { frequency: 'hourly' }, hours: { from: '09:00', until: '17:00' } },
  { repeat: { frequency: 'weekly', byDay: ['mon', 'fri'], at: ['08:00'] } },
  { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -1 }], at: ['18:00'] } },
  { repeat: { frequency: 'monthly', byMonthDay: [1, -1], at: ['09:00'] } },
  { repeat: { frequency: 'yearly', byMonth: [3, 9], byMonthDay: [15], at: ['09:00'] } },
  { repeat: { frequency: 'weekly', interval: 2, starts: '2027-03-01', at: ['08:00'] } },
  { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'Australia/Sydney', catchUp: 'skip' },
])('it accepts the repeat schedule %j', (schedule) => {
  expect<Schedule | undefined>(scheduleSchema.safeParse(schedule).data).toStrictEqual({
    zone: 'owner',
    catchUp: 'once',
    ...schedule,
  });
});

test('it keeps every field of a repeat schedule it accepts', () => {
  const schedule: Schedule = {
    repeat: {
      frequency: 'monthly',
      interval: 2,
      byDay: ['mon', { day: 'fri', nth: -1 }],
      byMonthDay: [1, -1],
      byMonth: [3, 9],
      at: ['08:00', '18:30'],
      starts: '2027-03-01',
    },
    hours: { from: '07:00', until: '19:00' },
    zone: 'Australia/Sydney',
    catchUp: 'skip',
  };

  expect<Schedule | undefined>(scheduleSchema.safeParse(schedule).data).toStrictEqual(schedule);
});

test.each([
  ['a frequency of fortnightly', ['repeat', 'frequency'], { repeat: { frequency: 'fortnightly' } }],
  [
    'an interval of 0',
    ['repeat', 'interval'],
    { repeat: { frequency: 'daily', interval: 0, at: ['08:00'] } },
  ],
  [
    'an interval above 1000',
    ['repeat', 'interval'],
    { repeat: { frequency: 'daily', interval: 1001, at: ['08:00'] } },
  ],
  [
    'an interval that is not whole',
    ['repeat', 'interval'],
    { repeat: { frequency: 'daily', interval: 1.5 } },
  ],
  [
    'an nth of 0',
    ['repeat', 'byDay', 0, 'nth'],
    { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: 0 }], at: ['08:00'] } },
  ],
  [
    'an nth of 6',
    ['repeat', 'byDay', 0, 'nth'],
    { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: 6 }], at: ['08:00'] } },
  ],
  [
    'an nth of -6',
    ['repeat', 'byDay', 0, 'nth'],
    { repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -6 }], at: ['08:00'] } },
  ],
  [
    'a byDay that is empty',
    ['repeat', 'byDay'],
    { repeat: { frequency: 'weekly', byDay: [], at: ['08:00'] } },
  ],
  [
    'a byDay of monday',
    ['repeat', 'byDay', 0],
    { repeat: { frequency: 'weekly', byDay: ['monday'], at: ['08:00'] } },
  ],
  [
    'a byMonthDay of 0',
    ['repeat', 'byMonthDay', 0],
    { repeat: { frequency: 'monthly', byMonthDay: [0], at: ['08:00'] } },
  ],
  [
    'a byMonthDay of 32',
    ['repeat', 'byMonthDay', 0],
    { repeat: { frequency: 'monthly', byMonthDay: [32], at: ['08:00'] } },
  ],
  [
    'a byMonthDay of -32',
    ['repeat', 'byMonthDay', 0],
    { repeat: { frequency: 'monthly', byMonthDay: [-32], at: ['08:00'] } },
  ],
  [
    'a byMonthDay that is empty',
    ['repeat', 'byMonthDay'],
    { repeat: { frequency: 'monthly', byMonthDay: [], at: ['08:00'] } },
  ],
  [
    'a byMonth of 0',
    ['repeat', 'byMonth', 0],
    { repeat: { frequency: 'yearly', byMonth: [0], at: ['08:00'] } },
  ],
  [
    'a byMonth of 13',
    ['repeat', 'byMonth', 0],
    { repeat: { frequency: 'yearly', byMonth: [13], at: ['08:00'] } },
  ],
  ['an at that is empty', ['repeat', 'at'], { repeat: { frequency: 'daily', at: [] } }],
  ['an at of 24:00', ['repeat', 'at', 0], { repeat: { frequency: 'daily', at: ['24:00'] } }],
  [
    'a starts that is no date',
    ['repeat', 'starts'],
    { repeat: { frequency: 'daily', starts: 'soon', at: ['08:00'] } },
  ],
  [
    'a starts of 30 February',
    ['repeat', 'starts'],
    { repeat: { frequency: 'daily', starts: '2027-02-30', at: ['08:00'] } },
  ],
  [
    'a repeat key it does not know',
    ['repeat'],
    { repeat: { frequency: 'daily', cron: '* * * * *' } },
  ],
  [
    'a zone that is not a zone',
    ['zone'],
    { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'Mars/X' },
  ],
  [
    'a repeat beside the old every',
    [],
    { repeat: { frequency: 'daily' }, every: 'day', at: '08:00' },
  ],
])('it refuses the repeat schedule with %s', (_name, path, schedule) => {
  expect(scheduleSchema.safeParse(schedule).error?.issues).toPartiallyContain({ path });
});

test("it refuses idleMinutes on a repeat's schedule as an unknown key", () => {
  const schedule = {
    repeat: { frequency: 'daily', at: ['09:00'] },
    hours: { from: '09:00', until: '17:00' },
    idleMinutes: 30,
  };

  expect(scheduleSchema.safeParse(schedule).error?.issues).toPartiallyContain({
    path: [],
    message: 'schedule takes repeat, hours, zone, catchUp, not idleMinutes',
  });
});
