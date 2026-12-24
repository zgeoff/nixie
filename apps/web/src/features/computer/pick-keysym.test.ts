import { expect, test } from 'bun:test';
import { pickKeysym } from './pick-keysym.ts';

test.each([
  ['a', 0x61],
  ['A', 0x41],
  [' ', 0x20],
  ['é', 0xe9],
  ['€', 0x1_00_20_ac],
  ['Enter', 0xff_0d],
  ['ArrowUp', 0xff_52],
  ['F1', 0xff_be],
  ['F12', 0xff_c9],
  ['Dead', null],
  ['F13', null],
  ['', null],
])('it gives the number of the key %p', (key, keysym) => {
  expect(pickKeysym(key)).toBe(keysym);
});
