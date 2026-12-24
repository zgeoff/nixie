import { expect, test } from 'bun:test';
import { isTextMatch } from './is-text-match.ts';

test.each([
  ['a match that asks for nothing', {}, true],
  ['the sender in another case', { from: ['garden club'] }, true],
  ['one of several senders', { from: ['+15550100001', 'GARDEN CLUB'] }, true],
  ['a part of the words in another case', { body: 'GATE CODE' }, true],
  ['a part of the sender', { from: ['Garden'] }, false],
  ['words that the text lacks', { body: 'parcel' }, false],
  ['the sender with other words', { from: ['Garden Club'], body: 'parcel' }, false],
])('it answers %s', (_name, match, expected) => {
  const isMatch = isTextMatch(match, { from: 'Garden Club', body: 'Your gate code is 5521' });

  expect(isMatch).toBe(expected);
});

test.each([
  [{}, true],
  [{ from: ['Garden Club'] }, false],
  [{ body: 'code' }, false],
])('it matches a text that nixie cannot read with %j: %p', (match, expected) => {
  expect(isTextMatch(match, { from: null, body: null })).toBe(expected);
});
