import { expect, test } from 'bun:test';
import { toActRefused } from './to-act-refused.ts';

test('it says when a stopped act may have happened', () => {
  expect(toActRefused({ reason: 'unreachable', mayHaveActed: true })).toStrictEqual({
    kind: 'refused',
    reason: 'unreachable',
    message:
      'The site did not answer. It may have happened all the same, so look at the page before you try again.',
    page: null,
  });
});

test('it says nothing of that for an act that did nothing', () => {
  expect(toActRefused({ reason: 'gone', mayHaveActed: false }).message).not.toContain(
    'all the same',
  );
});
