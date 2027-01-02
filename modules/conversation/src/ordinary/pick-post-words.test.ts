import { expect, test } from 'bun:test';
import { pickPostWords } from './pick-post-words.ts';

test('it keeps the files, the zone, the written time and the device beside the words', () => {
  const words = pickPostWords(
    {
      message: 'Prune the figs',
      files: ['file-1'],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
    },
    'the kitchen tablet',
  );

  expect(words).toStrictEqual({
    text: 'Prune the figs',
    fileIDs: ['file-1'],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
    session: 'the kitchen tablet',
  });
});

test('it keeps which parts of a message you pasted or dropped', () => {
  const pasted = [
    { start: 4, end: 9, source: 'pasted' as const },
    { start: 9, end: 15, source: 'dropped' as const },
  ];

  const words = pickPostWords({ message: 'Sow beans, kale', pasted }, null);

  expect(words).toStrictEqual({ text: 'Sow beans, kale', pasted });
});

test.each([
  ['past the end of the text', [{ start: 4, end: 16 }]],
  ['with nothing in it', [{ start: 4, end: 4 }]],
  ['that ends before it starts', [{ start: 9, end: 4 }]],
  [
    'that shares a part with the one before it',
    [
      { start: 0, end: 5 },
      { start: 4, end: 9 },
    ],
  ],
  [
    'that comes before the one before it',
    [
      { start: 9, end: 12 },
      { start: 0, end: 4 },
    ],
  ],
])('it takes all of the text as typed for a pasted part %s', (_case, spans) => {
  const words = pickPostWords(
    {
      message: 'Sow beans, kale',
      pasted: spans.map((span) => ({ ...span, source: 'pasted' as const })),
    },
    null,
  );

  expect(words).toStrictEqual({ text: 'Sow beans, kale' });
});

test('it drops the pasted parts of a file with no words', () => {
  const words = pickPostWords(
    { message: '', pasted: [{ start: 0, end: 3, source: 'pasted' }], files: ['file-1'] },
    null,
  );

  expect(words).toStrictEqual({ text: '', fileIDs: ['file-1'] });
});

// A flower counts as two here, as it does in the browser that measured the part.
test('it places a pasted part by the same count that the browser uses', () => {
  const pasted = [{ start: 2, end: 6, source: 'pasted' as const }];
  const words = pickPostWords({ message: '\u{1F33B}kale', pasted }, null);

  expect(words).toStrictEqual({ text: '\u{1F33B}kale', pasted });
});
