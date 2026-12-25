import { expect, test } from 'bun:test';
import { formatLastBackup } from './format-last-backup.ts';

test.each([
  ['Pacific/Auckland', 'Last good backup: 4 Mar 2031, 11:12.'],
  ['UTC', 'Last good backup: 3 Mar 2031, 22:12.'],
])('it gives the time of the last good backup in %s', (zone, expected) => {
  const line = formatLastBackup(Date.UTC(2031, 2, 3, 22, 12), zone);

  expect(line).toBe(expected);
});

test('it says that no backup has reached storage before the first one', () => {
  expect(formatLastBackup(null, 'UTC')).toBe('No backup has reached storage yet.');
});
