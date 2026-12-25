import { expect, test } from 'bun:test';
import { findNamedCharacter } from './find-named-character.ts';

test.each([
  ['nbsp', true, '\u{A0}'],
  ['apos', true, "'"],
  ['amp', false, '&'],
  ['rsquo', true, '’'],
  ['rsquo', false, null],
  ['harbour', true, null],
  ['constructor', true, null],
])('it finds the name %s, whose semicolon is there %p, as %p', (name, isEnded, character) => {
  expect(findNamedCharacter(name, isEnded)).toBe(character);
});

// Skipped until nixie has a library with every name of HTML, which waits for a decision.
test.skipIf(true)('it finds a name that only the full table of HTML holds', () => {
  expect(findNamedCharacter('eacute', true)).toBe('é');
});
