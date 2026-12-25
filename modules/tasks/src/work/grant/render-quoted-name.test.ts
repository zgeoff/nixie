import { expect, test } from 'bun:test';
import { renderQuotedName } from './render-quoted-name.ts';

test.each([
  ['a plain name', "Tim's peas", `"Tim's peas"`],
  ['a double quote', 'Sow" only', String.raw`"Sow\" only"`],
  ['a backslash before a quote', String.raw`Sow\" only`, String.raw`"Sow\\\" only"`],
  ['a curly quote', 'Sow\u201D only', '"SowU+201D only"'],
  ['two single quotes in a row', "Sow'' only", '"SowU+0027U+0027 only"'],
  ['a mark that turns the text', 'Sow\u202Eylno', '"SowU+202Eylno"'],
])('it quotes %s so that nothing in it closes the quotes', (_title, name, expected) => {
  expect(renderQuotedName(name)).toBe(expected);
});
