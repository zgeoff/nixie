import { expect, test } from 'bun:test';
import { parseMessageZone } from './parse-message-zone.ts';

test.each([
  [{ key: 'k-1', value: { text: 'Prune the figs', zone: 'Asia/Tokyo' } }, 'Asia/Tokyo'],
  [{ key: 'k-1', value: { text: 'Prune the figs' } }, null],
  [{ key: 'k-1', value: { text: 'Prune the figs', zone: 9 } }, null],
  [{ key: 'k-1', value: 'Prune the figs' }, null],
  [null, null],
])('it reads the zone of %j as %p', (payload, zone) => {
  expect(parseMessageZone(payload)).toBe(zone);
});
