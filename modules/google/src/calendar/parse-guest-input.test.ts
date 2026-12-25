import { expect, test } from 'bun:test';
import { parseGuestInput } from './parse-guest-input.ts';

test('it gives each guest once in one form, without the account itself', () => {
  const parsed = parseGuestInput(
    'guests',
    ['Sam@Example.org', 'sam@example.org', 'ROBIN@library.example', 'kim@example.org'],
    'robin@library.example',
  );

  expect(parsed).toStrictEqual({ kind: 'guests', guests: ['sam@example.org', 'kim@example.org'] });
});

test.each(['sam', 'Sam <sam@example.org>', 'sam@example.org,kim@example.org', ' sam@example.org'])(
  'it refuses %p, and says which one is wrong',
  (text) => {
    expect(parseGuestInput('addGuests', ['kim@example.org', text], '')).toMatchObject({
      kind: 'invalid',
      path: ['addGuests', 1],
    });
  },
);
