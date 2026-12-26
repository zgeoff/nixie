import { expect, test } from 'bun:test';
import { toKeptOrigin } from './to-kept-origin.ts';

test.each(['https://ams.api.mail.example', 'https://AMS.api.mail.example:443'])(
  'it keeps the regional host %s in its one form',
  (place) => {
    expect(toKeptOrigin(place, ['.api.mail.example'])).toBe('https://ams.api.mail.example');
  },
);

test.each([
  'https://evil.example',
  'https://api.mail.example.evil.example',
  'https://evilapi.mail.example',
  'http://ams.api.mail.example',
  'https://ams.api.mail.example:8443',
  'https://api.mail.example',
  'not a place',
])('it keeps nothing for %s', (place) => {
  expect(toKeptOrigin(place, ['.api.mail.example'])).toBeNull();
});
