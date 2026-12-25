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
  ['Garden-Club', 'Garden Club'],
  ['+1 555-010-0001', '+15550100001'],
])('it takes %j for another sender than %j', (asked, from) => {
  expect(isTextMatch({ from: [asked] }, { from, body: 'Hi' })).toBeFalse();
});

test('it matches letters that Unicode writes in two ways', () => {
  const composed = 'Caf\u{E9}';
  const decomposed = 'Cafe\u{301}';

  const isMatch = isTextMatch(
    { from: [decomposed], body: composed },
    { from: composed, body: `${decomposed} is open` },
  );

  expect(isMatch).toBeTrue();
});

test.each([
  [{}, true],
  [{ from: ['Garden Club'] }, false],
  [{ body: 'code' }, false],
])('it matches a text that nixie cannot read with %j: %p', (match, expected) => {
  expect(isTextMatch(match, { from: null, body: null })).toBe(expected);
});
