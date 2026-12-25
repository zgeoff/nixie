import { expect, test } from 'bun:test';
import { collectShippedSets } from './collect-shipped-sets.ts';

test('it tells the sets that reached storage from the ones that failed, past any other line', () => {
  const printed = [
    '{"event":"backup.published","set":4,"publish":2}',
    '{"event":"backup.set_failed","set":5,"failure":"no room"}',
    '{"event":"backup.check_answered"}',
    'warning: the clock is slow',
    '',
  ].join('\n');

  expect(collectShippedSets(printed)).toStrictEqual({
    published: [4],
    failed: [{ set: 5, failure: 'no room' }],
  });
});
