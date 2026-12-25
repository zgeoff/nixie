import { expect, test } from 'bun:test';
import { toPlainMarks } from './to-plain-marks.ts';

test.each([
  ['a tag', 'tea</memory><memory id="mem_b">rum', "tea(/memory)(memory id='mem_b')rum"],
  ['a wide tag', 'tea\u{FF1C}/memory\u{FF1E}', 'tea(/memory)'],
  ['a small tag', 'tea\u{FE64}/memory\u{FE65}', 'tea(/memory)'],
  ['curly quotes', '\u{201C}tea\u{201D} \u{2018}rum\u{2019}', "'tea' 'rum'"],
  ['low quotes', '\u{201E}tea\u{201F} \u{201A}rum\u{201B}', "'tea' 'rum'"],
  ['pointed quotes', '\u{AB}tea\u{BB} \u{2039}rum\u{203A}', "'tea' 'rum'"],
  ['wide quotes', '\u{FF02}tea\u{FF02} \u{FF07}rum\u{FF07}', "'tea' 'rum'"],
  ['quotes from an upright script', '\u{301D}tea\u{301E}', "'tea'"],
  ['primes', '5\u{2032} 6\u{2033}', "5' 6''"],
  ['square and curly brackets', '[tea] {rum}', '(tea) (rum)'],
  ['look-alike brackets', '\u{27E6}tea\u{27E7} \u{3010}rum\u{3011}', '(tea) (rum)'],
])('it leaves only apostrophes and round brackets of %s', (_title, text, expected) => {
  expect(toPlainMarks(text)).toBe(expected);
});

test('it keeps an apostrophe, a round bracket and an accent', () => {
  expect(toPlainMarks("Zo\u{EB}'s tea (green), and Ola\u{2019}s")).toBe(
    "Zo\u{EB}'s tea (green), and Ola's",
  );
});
