import { expect, test } from 'bun:test';
import { formatForgetLeft } from './format-forget-left.ts';

test.each([
  ['pending', null, 'Older backups still hold it. The next backup takes it out.'],
  [
    'failed',
    'the storage refused the copy',
    'Older backups still hold it, because the backup that would take it out failed: the storage refused the copy',
  ],
  [
    'failed',
    null,
    'Older backups still hold it, because the backup that would take it out failed.',
  ],
  ['complete', null, 'No backup in storage can open it.'],
  ['unknown', null, "nixie can't read its backup folder, so it can't tell."],
] as const)('it words the %s state as one line, with the failure %j', (forget, failure, line) => {
  expect(formatForgetLeft({ forget, failure })).toBe(line);
});
