import { expect, test } from 'bun:test';
import { formatTurnEnd } from './format-turn-end.ts';

test.each([
  ['finished', 'msg-2', false, null],
  ['finished', null, false, 'This turn ended with no reply.'],
  ['interrupted', null, false, 'You interrupted this turn.'],
  ['interrupted', null, true, 'Your message cut in.'],
  ['failed', null, false, null],
  [
    'limit',
    null,
    false,
    'nixie stopped this turn at its limit of model requests. Send a message to go on.',
  ],
  [null, null, false, null],
] as const)(
  'it words a turn that ended as %p with the reply %p and a cut-in %p',
  (outcome, replyID, hasCutIn, expected) => {
    expect(formatTurnEnd({ outcome, replyID, isSilent: false }, hasCutIn)).toBe(expected);
  },
);

test('it says nothing of a turn that ended silently on purpose', () => {
  expect(formatTurnEnd({ outcome: 'finished', replyID: null, isSilent: true }, false)).toBeNull();
});
