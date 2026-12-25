import { expect, test } from 'bun:test';
import { collectTextParts } from './collect-text-parts.ts';

test('it cuts a text at the end of a line, and loses nothing', () => {
  expect(collectTextParts('one two\nthree four', 12)).toStrictEqual(['one two\n', 'three four']);
});

test('it cuts at a space when a line is longer than a part', () => {
  expect(collectTextParts('one two three', 9)).toStrictEqual(['one two ', 'three']);
});

test('it never cuts inside a character or a link tag', () => {
  expect({
    characters: collectTextParts('ééé', 3),
    tags: collectTextParts('Open it [L4 · a.example] now', 22),
  }).toStrictEqual({
    characters: ['é', 'é', 'é'],
    tags: ['Open it ', '[L4 · a.example] now'],
  });
});

test('it gives a text with no words as one empty part', () => {
  expect(collectTextParts('', 10)).toStrictEqual(['']);
});
