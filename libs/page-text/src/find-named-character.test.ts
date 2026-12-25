import { expect, test } from 'bun:test';
import { findNamedCharacter } from './find-named-character.ts';

test.each([
  ['nbsp', true, '\u{A0}'],
  ['yuml', true, 'ÿ'],
  ['szlig', false, 'ß'],
  ['divide', false, '÷'],
  ['Eacute', true, 'É'],
  ['rsquo', true, '’'],
  ['diams', true, '♦'],
  ['ensp', true, '\u{2002}'],
  ['rsquo', false, null],
  ['harbour', true, null],
  ['constructor', true, null],
])('it finds the name %s, whose semicolon is there %p, as %p', (name, isEnded, character) => {
  expect(findNamedCharacter(name, isEnded)).toBe(character);
});
