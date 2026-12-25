import { expect, test } from 'bun:test';
import { cutToLine } from './cut-to-line.ts';

test.each([
  {
    title: 'one short line',
    text: ' Slate is cheaper. ',
    cut: { text: 'Slate is cheaper.', isCut: false },
  },
  {
    title: 'the first of two lines',
    text: '\nSlate.\nTiles.',
    cut: { text: 'Slate.', isCut: true },
  },
  { title: 'an empty text', text: ' ', cut: { text: '', isCut: false } },
])('it keeps $title', (row) => {
  expect(cutToLine(row.text)).toStrictEqual(row.cut);
});

test('it cuts a long line at 200 characters, and never through a character', () => {
  const cut = cutToLine('\u{1F33B}'.repeat(201));

  expect(cut).toStrictEqual({ text: `${'\u{1F33B}'.repeat(199)}…`, isCut: true });
});
