import { expect, test } from 'bun:test';
import { renderMisleadingMarks } from './render-misleading-marks.ts';

test.each([
  ['a curly quote', 'tea\u{201D}', 'teaU+201D'],
  ['a modifier letter that looks like a quote', 'tea\u{2BA}', 'teaU+02BA'],
  ['a double accent', 'tea\u{2DD}', 'teaU+02DD'],
  ['a double apostrophe', 'tea\u{2EE}', 'teaU+02EE'],
  ['a Hebrew quote', 'tea\u{5F4}', 'teaU+05F4'],
  ['a ditto mark', 'tea\u{3003}', 'teaU+3003'],
  ['a quote outside the first plane', 'tea\u{1F677}', 'teaU+1F677'],
  ['2 single quotes that look like one', 'tea\u{2019}\u{2019}', 'teaU+2019U+2019'],
  ['2 different single quotes in a row', "tea'\u{2019}", 'teaU+0027U+2019'],
  [
    '2 single quotes with an unseen mark between them',
    'tea\u{2019}\u{200B}\u{2019}',
    'teaU+2019U+200BU+2019',
  ],
  [
    '2 single quotes with a control character between them',
    'tea\u{2019}\u{80}\u{2019}',
    'teaU+2019U+0080U+2019',
  ],
  ['a mark that turns the text', 'tea\u{202E}', 'teaU+202E'],
  ['a line separator', 'tea\u{2028}', 'teaU+2028'],
])('it writes the code of %s', (_name, text, shown) => {
  expect(renderMisleadingMarks(text)).toBe(shown);
});

test.each(['Sam\u{2019}s beds', "o'clock", '5\u{2032} deep', '\u{65E5}\u{8A18}', '\u{1F33B}'])(
  'it leaves %s as it is',
  (text) => {
    expect(renderMisleadingMarks(text)).toBe(text);
  },
);
