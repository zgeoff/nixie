import { expect, test } from 'bun:test';
import { makePlainLog } from './make-plain-log.ts';

test('it prints each line as one plain warning', () => {
  const lines: string[] = [];

  const log = makePlainLog((line) => {
    lines.push(line);
  });

  log('store.commit_hook_failed', { error: 'TypeError', code: 'ERR_CLOSED' }, 'error');
  log('store.ended');

  expect(lines).toStrictEqual([
    'warning: store.commit_hook_failed, error TypeError, code ERR_CLOSED',
    'warning: store.ended',
  ]);
});
