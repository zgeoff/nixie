import { expect, test } from 'bun:test';
import { z } from 'zod';
import { scheduleSchema } from './schedule-schema.ts';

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
