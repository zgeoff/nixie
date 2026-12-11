import { expect, test } from 'bun:test';
import { isUnderHostSuffix } from './is-under-host-suffix';

test.each([
  ['https://ams.api.fastmail.com/jmap/api/', true],
  ['https://a.b.api.fastmail.com/', true],
  ['https://AMS.API.FASTMAIL.COM/', true],
  ['https://ams.api.fastmail.com:8443/', true],
  ['https://api.fastmail.com/', false],
  ['https://evilapi.fastmail.com/', false],
  ['https://api.fastmail.com.example/', false],
  ['https://ams.api.fastmail.com.example/', false],
  ['https://www.fastmail.com/', false],
  ['http://ams.api.fastmail.com/', false],
  ['wss://ams.api.fastmail.com/', false],
])('it answers %s as %p under .api.fastmail.com', (url, isUnder) => {
  expect(isUnderHostSuffix(new URL(url), ['.api.fastmail.com'])).toBe(isUnder);
});

test('it answers false for every host when no suffix is set', () => {
  expect(isUnderHostSuffix(new URL('https://ams.api.fastmail.com/'), [])).toBe(false);
});
