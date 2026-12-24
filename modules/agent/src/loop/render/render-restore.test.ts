import { expect, test } from 'bun:test';
import { renderRestore } from './render-restore.ts';

test('it names the backup time, and says in a second sentence that nothing after it is known', () => {
  expect(renderRestore(Date.parse('2026-03-03T03:00:00Z'), 'Europe/London')).toBe(
    'nixie was restored from a backup taken at Tue 3 Mar, 03:00, London. The log holds nothing after that time.',
  );
});
