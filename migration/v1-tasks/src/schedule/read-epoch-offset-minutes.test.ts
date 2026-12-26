import { expect, test } from 'bun:test';
import { readEpochOffsetMinutes } from './read-epoch-offset-minutes';

test.each([
  ['Australia/Sydney', null, 600],
  ['America/New_York', null, -300],
  ['owner', 'Asia/Kolkata', 330],
  ['owner', null, 0],
])(
  'it gives the offset in 1970 of a schedule in %s for an owner in %s as %p',
  (zone, ownerZone, expected) => {
    expect(readEpochOffsetMinutes({ schedule: { zone } }, ownerZone)).toBe(expected);
  },
);

test('it gives no offset for a trigger with no schedule', () => {
  expect(readEpochOffsetMinutes({ at: '2027-01-01T00:00:00Z' }, 'Asia/Kolkata')).toBe(0);
});
