import { expect, test } from 'bun:test';
import { z } from 'zod';
import { TIME_OFFERS, repeatsMatch } from './time-offers.ts';

test('it offers the original input schema for a repeating wait', () => {
  const schema = z.toJSONSchema(TIME_OFFERS.repeats.match, { io: 'input' });

  expect(schema).toStrictEqual(z.toJSONSchema(repeatsMatch, { io: 'input' }));
});

test('it reads reordered date selectors alike and keeps the weekday ordinals', () => {
  const repeat = {
    frequency: 'yearly',
    byDay: [{ day: 'fri', nth: 1 }, { day: 'fri', nth: -1 }, { day: 'mon' }],
    byMonth: [6, 4],
    byMonthDay: [30, 1],
    at: ['09:00'],
  };

  const parsed = TIME_OFFERS.repeats.match.parse({ schedule: { repeat } });

  expect(parsed).toStrictEqual({
    schedule: {
      zone: 'owner',
      catchUp: 'once',
      repeat: {
        frequency: 'yearly',
        interval: 1,
        byDay: ['mon', { day: 'fri', nth: -1 }, { day: 'fri', nth: 1 }],
        byMonth: [4, 6],
        byMonthDay: [1, 30],
        at: ['09:00'],
      },
    },
  });
});
