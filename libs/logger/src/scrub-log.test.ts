import { expect, mock, test } from 'bun:test';
import { scrubLog } from './scrub-log.ts';
import type { Log } from './types.ts';

test('it cuts known secrets from every string and keeps the other fields', () => {
  const log = mock<Log>();
  const scrubbed = scrubLog(log, (text) => text.replaceAll('larkspur', '[secret removed]'));

  scrubbed('gate.failed', { code: 'E-larkspur', tries: 2, isOpen: false, atMs: null }, 'warn');

  expect(log.mock.calls).toStrictEqual([
    ['gate.failed', { code: 'E-[secret removed]', tries: 2, isOpen: false, atMs: null }, 'warn'],
  ]);
});
