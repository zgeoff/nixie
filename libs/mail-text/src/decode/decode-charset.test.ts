import { expect, test } from 'bun:test';
import { decodeCharset } from './decode-charset.ts';

test.each([
  ['koi8-r', [0xf0, 0xd2, 0xc9, 0xd7, 0xc5, 0xd4], 'Привет'],
  ['windows-1251', [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2], 'Привет'],
  ['CP1251', [0xcf], 'П'],
  ['iso-8859-1', [0xe9], 'é'],
  ['latin1', [0xe9], 'é'],
  ['iso-8859-2', [0xb1], 'ą'],
  ['iso-8859-15', [0xa4], '€'],
  ['windows-1252', [0x80], '€'],
  ['shift_jis', [0x93, 0xfa, 0x96, 0x7b], '日本'],
  ['iso-2022-jp', [0x1b, 0x24, 0x42, 0x46, 0x7c, 0x4b, 0x5c, 0x1b, 0x28, 0x42], '日本'],
  ['gb2312', [0xc4, 0xe3], '你'],
  ['big5', [0xa7, 0x41], '你'],
  ['euc-kr', [0xc7, 0xd1], '한'],
  [' utf-8 ', [0xc3, 0xa9], 'é'],
  ['us-ascii', [0xc3, 0xa9], 'é'],
  ['no-such-charset', [0xc3, 0xa9], 'é'],
  ['', [0xc3, 0xa9], 'é'],
])('it reads bytes in %j', (charset, bytes, expected) => {
  expect(decodeCharset(new Uint8Array(bytes), charset)).toBe(expected);
});
