import { expect, test } from 'bun:test';
import { pickSeenVersion } from './pick-seen-version.ts';

test.each([
  {
    name: 'keeps the version the user read when nixie draws a new one',
    seen: { version: 'version-1', isRefused: false },
    shown: 'version-2',
    expected: { version: 'version-1', isRefused: false },
  },
  {
    name: 'takes the version the card shows once nixie refused the old one',
    seen: { version: 'version-1', isRefused: true },
    shown: 'version-2',
    expected: { version: 'version-2', isRefused: false },
  },
  {
    name: 'waits for the new version when nixie refused the one the card still shows',
    seen: { version: 'version-1', isRefused: true },
    shown: 'version-1',
    expected: { version: 'version-1', isRefused: true },
  },
])('it $name', (row) => {
  expect(pickSeenVersion(row.seen, row.shown)).toStrictEqual(row.expected);
});
