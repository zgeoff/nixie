import { expect, test } from 'bun:test';
import { buildPasteKeys } from './build-paste-keys.ts';

test.each([
  ['Hi~', [0x48, 0x69, 0x7e]],
  ['a\r\nb\rc\nd', [0x61, 0xff_0d, 0x62, 0xff_0d, 0x63, 0xff_0d, 0x64]],
  ['a\tb', [0x61, 0xff_09, 0x62]],
  ['café €5', [0x63, 0x61, 0x66, 0x20, 0x35]],
])('it types %p as keys', (text, keys) => {
  expect(buildPasteKeys(text)).toStrictEqual(keys);
});
