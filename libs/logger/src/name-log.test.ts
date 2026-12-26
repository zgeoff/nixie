import { expect, mock, test } from 'bun:test';
import { nameLog } from './name-log.ts';
import type { Log } from './types.ts';

test('it puts the feature first on each line, which no field replaces', () => {
  const log = mock<Log>();

  nameLog(log, 'mail')('mail.poll_failed', { status: 503, feature: 'garden' }, 'warn');

  expect(log.mock.calls).toStrictEqual([
    ['mail.poll_failed', { feature: 'mail', status: 503 }, 'warn'],
  ]);
});
