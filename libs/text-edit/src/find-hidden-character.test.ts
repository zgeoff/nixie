import { expect, test } from 'bun:test';
import { findHiddenCharacter } from './find-hidden-character.ts';

test.each([
  ['a zero-width space', 'Turn \u{200B} it.', { line: 1, codePoint: 'U+200B' }],
  [
    'a control character on the third line',
    'Turn.\nWater.\nRe\u{7}st.',
    { line: 3, codePoint: 'U+0007' },
  ],
  [
    'a tag character, past the 16-bit range',
    'Turn \u{E0041} it.',
    { line: 1, codePoint: 'U+E0041' },
  ],
  ['the first of two', 'Turn \u{202E} it.\n\u{200B}', { line: 1, codePoint: 'U+202E' }],
  ['the first character of a range', '\u{2066}', { line: 1, codePoint: 'U+2066' }],
  ['the last character of a range', '\u{206F}', { line: 1, codePoint: 'U+206F' }],
  ['a hidden character after an emoji', '\u{1F33B}\n\u{AD}', { line: 2, codePoint: 'U+00AD' }],
  ['a filler that shows as nothing', 'Turn\u{3164} it.', { line: 1, codePoint: 'U+3164' }],
  ['a grapheme joiner', 'Turn\u{34F} it.', { line: 1, codePoint: 'U+034F' }],
  [
    'the second of two variation selectors in a row',
    'Hot \u{26A0}\u{FE0F}\u{FE01} heap',
    { line: 1, codePoint: 'U+FE01' },
  ],
])('it finds %s', (_case, text, hidden) => {
  expect(findHiddenCharacter(text)).toStrictEqual(hidden);
});

test.each([
  ['an empty text', ''],
  ['tabs and line ends', 'Turn.\tWater.\r\nRest.\n'],
  ['an emoji with its variation selector', 'Hot \u{26A0}\u{FE0F} heap \u{1F33B}'],
  ['the characters on each side of a range', '\u{2065}\u{2070}'],
  ['a lone surrogate', 'Turn \u{D83C} it.'],
])('it finds nothing in %s', (_case, text) => {
  expect(findHiddenCharacter(text)).toStrictEqual(null);
});
