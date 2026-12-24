import { expect, test } from 'bun:test';
import { pickMessageZone } from './pick-message-zone.ts';

test.each([['Asia/Tokyo'], ['US/Eastern'], ['UTC']])(
  'it picks %s, which the message names and the runtime knows',
  (zone) => {
    expect(pickMessageZone(zone, 'Europe/London')).toBe(zone);
  },
);

test.each([
  { title: 'a missing zone', zone: undefined },
  { title: 'an unknown zone', zone: 'Atlantis/Poseidonia' },
  { title: 'a zone that is no text', zone: 42 },
])('it picks the default zone for $title', (row) => {
  expect(pickMessageZone(row.zone, 'UTC')).toBe('UTC');
});
