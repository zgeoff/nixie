import { expect, test } from 'bun:test';
import { isOwnMessage } from './is-own-message.ts';

test.each([
  ['typed', [], true],
  ['pasted in full', [{ start: 0, end: 33, source: 'pasted' }], false],
  ['dropped in full', [{ start: 0, end: 33, source: 'dropped' }], false],
  ['typed in part', [{ start: 11, end: 33, source: 'pasted' }], true],
  [
    'pasted in two parts with only a mark typed between them',
    [
      { start: 0, end: 9, source: 'pasted' },
      { start: 10, end: 33, source: 'pasted' },
    ],
    false,
  ],
  [
    'pasted in full, with its parts out of order',
    [
      { start: 5, end: 33, source: 'pasted' },
      { start: 0, end: 5, source: 'pasted' },
    ],
    false,
  ],
])('it judges a message that the user %s', (_title, pasted, expected) => {
  const isOwn = isOwnMessage({
    from: { kind: 'user', actorID: 'actor-owner', actionID: 'act-1' },
    value: { text: 'Keep this: the gate code changed.', pasted },
  });

  expect(isOwn).toBe(expected);
});

test.each([
  ['the words a runner heard the user say', { kind: 'heard', feature: 'voice' }, 'Keep this', true],
  ['the words a feature sent', { kind: 'feature', name: 'letters' }, 'Keep this', false],
  ['a message with no words', { kind: 'heard', feature: 'voice' }, '', false],
] as const)('it judges %s', (_title, from, text, expected) => {
  expect(isOwnMessage({ from, value: { text } })).toBe(expected);
});
