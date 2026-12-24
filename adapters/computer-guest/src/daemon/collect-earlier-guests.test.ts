import { expect, test } from 'bun:test';
import { collectEarlierGuests } from './collect-earlier-guests.ts';

test('it collects another guest of the same program and user, whatever its other settings', () => {
  const guests = collectEarlierGuests(
    [
      { pid: 7, uid: 0, argv: ['bun', '/opt/nixie/guest.js', 'serve'] },
      { pid: 5, uid: 0, argv: ['bun', '/opt/nixie/guest.js', 'serve', '--idle-ms=900'] },
      { pid: 6, uid: 0, argv: ['bun', '/opt/nixie/guest.js', 'connect'] },
      { pid: 8, uid: 1002, argv: ['bun', '/opt/nixie/guest.js', 'serve'] },
      { pid: 9, uid: 0, argv: ['setsid', '--fork', 'bun', '/opt/nixie/guest.js', 'serve'] },
      { pid: 10, uid: 0, argv: [] },
    ],
    7,
  );

  expect(guests).toStrictEqual([5]);
});

test('it collects nothing when the list does not hold this guest', () => {
  const guests = collectEarlierGuests([{ pid: 5, uid: 0, argv: ['bun', 'guest.js', 'serve'] }], 7);

  expect(guests).toStrictEqual([]);
});
