import { expect, test } from 'bun:test';
import { toActRefused } from './to-act-refused.ts';

test('it says when a stopped act may have happened', () => {
  expect(toActRefused({ reason: 'unreachable', mayHaveActed: true })).toStrictEqual({
    kind: 'refused',
    reason: 'unreachable',
    message:
      'The site did not answer. It may have happened all the same, so look at the page before you try again.',
  });
});

test('it passes on what the browser called a page that never came', () => {
  const refused = toActRefused({
    reason: 'unreachable',
    mayHaveActed: false,
    error: 'net::ERR_NAME_NOT_RESOLVED',
  });

  expect(refused.message).toBe('The site did not answer: net::ERR_NAME_NOT_RESOLVED.');
});

test('it says that the disk is full, under a kind of its own', () => {
  expect(toActRefused({ reason: 'disk-full', mayHaveActed: false })).toStrictEqual({
    kind: 'refused',
    reason: 'disk-full',
    message: "The computer's disk is full, so the file was not saved whole.",
  });
});

test('it says nothing of that for an act that did nothing', () => {
  expect(toActRefused({ reason: 'gone', mayHaveActed: false }).message).not.toContain(
    'all the same',
  );
});
