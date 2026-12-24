import { expect, test } from 'bun:test';
import { isOwnMessage } from './is-own-message.ts';

test.each([
  ['typed in full', {}, true],
  ['pasted in full', { pasted: [{ start: 0, end: 33, source: 'pasted' }] }, false],
  ['typed around a pasted part', { pasted: [{ start: 11, end: 33, source: 'pasted' }] }, false],
  ['typed around a dropped part', { pasted: [{ start: 11, end: 33, source: 'dropped' }] }, false],
  ['typed beside a dropped file', { fileIDs: ['file-leaflet'] }, false],
])('it judges a message that the user %s', (_title, parts, expected) => {
  const isOwn = isOwnMessage({
    from: { kind: 'user', actorID: 'actor-owner', actionID: 'act-1' },
    value: { text: 'Keep this: the gate code changed.', ...parts },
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
