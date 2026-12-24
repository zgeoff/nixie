import { expect, test } from 'bun:test';
import { formatPartText } from './format-part-text.ts';
import type { ShownPart } from './types.ts';

test.each<[ShownPart, string | null]>([
  [
    { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
    'The volume that holds nixie.db is 93% full.',
  ],
  [
    { part: 'sandboxes', isReady: false, reason: 'The sandbox host does not answer.' },
    'The sandbox host does not answer.',
  ],
  [
    { part: 'files', isReady: false, reason: "nixie can't find 1 of the 2 files it keeps" },
    "nixie can't find 1 of the 2 files it keeps.",
  ],
  [{ part: 'backups', isReady: true, note: 'backups are off' }, 'Backups are off.'],
  [{ part: 'store', isReady: true }, null],
])('it words %j', (part, text) => {
  expect(formatPartText(part)).toBe(text);
});
