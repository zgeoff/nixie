import { expect, test } from 'bun:test';
import { collectUnseenProblems } from './collect-unseen-problems.ts';

test.each([
  ['plain words', { changes: [{ find: 'dawn', replace: 'dusk 🌻' }], append: 'Weed.' }, []],
  [
    'a hidden character in body',
    { body: 'Dig.\u{202E}' },
    ['body: line 1 holds U+202E, a hidden or bidirectional control character'],
  ],
  [
    'a hidden character in append',
    { append: 'Dig.\u{202E}' },
    ['append: line 1 holds U+202E, a hidden or bidirectional control character'],
  ],
  [
    'a hidden character that a later change takes out',
    {
      changes: [
        { find: 'dawn', replace: '\u{202E}dusk' },
        { find: '\u{202E}', replace: '' },
      ],
    },
    [
      'replace of change 1: line 1 holds U+202E, a hidden or bidirectional control character',
      'find of change 2: line 1 holds U+202E, a hidden or bidirectional control character',
    ],
  ],
  [
    'two halves of a character',
    {
      changes: [
        { find: 'dawn', replace: `${String.fromCodePoint(0xd8_3c)}#` },
        { find: '#', replace: String.fromCodePoint(0xdf_3b) },
      ],
    },
    [
      'replace of change 1: the text holds half of a character. Write the whole character.',
      'replace of change 2: the text holds half of a character. Write the whole character.',
    ],
  ],
])('#collectUnseenProblems gives the problems of %s', (_case, parts, problems) => {
  expect(collectUnseenProblems({ name: 'garden', version: 'v1', ...parts })).toStrictEqual(
    problems,
  );
});
