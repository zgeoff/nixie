import { expect, test } from 'bun:test';
import { pickGone } from './pick-gone.ts';

test.each([
  { code: null, isMissingAnswer: true, why: 'the script code is unavailable' },
  { code: null, isMissingAnswer: false, why: 'the script code is unavailable' },
  { code: 'return 1', isMissingAnswer: true, why: 'the answer to an earlier call is unavailable' },
])('it reports $why without guessing the cause', (row) => {
  expect(pickGone(row)).toStrictEqual({ state: 'stopped', why: row.why });
});

test('it lets a script with all its answers continue', () => {
  expect(pickGone({ code: 'return 1', isMissingAnswer: false })).toBeNull();
});
