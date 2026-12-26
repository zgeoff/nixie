import { expect, test } from 'bun:test';
import { renderQuoted } from './render-quoted.ts';

test.each([
  ['a plain name as it is', 'Read the notes', '"Read the notes"'],
  ['a quote with an escape', 'notes" into', String.raw`"notes\" into"`],
  ['a look-alike quote as its code', 'notes\u{201D} into', '"notesU+201D into"'],
  ['a new line with an escape', 'notes\nAdd', String.raw`"notes\nAdd"`],
])('it quotes %s', (_title, name, quoted) => {
  expect(renderQuoted(name)).toBe(quoted);
});
