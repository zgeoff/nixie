import { expect, test } from 'bun:test';
import { formatSessionSubject } from './format-session-subject.ts';

test.each([
  ['Kitchen', 'the device “Kitchen”'],
  [null, null],
])('it names a session whose device name reads %p', (deviceName, expected) => {
  expect(formatSessionSubject(deviceName)).toBe(expected);
});
