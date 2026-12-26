import { expect, test } from 'bun:test';
import { isAddressBarChord } from './is-address-bar-chord.ts';

test.each([
  [['ctrl', 'l'], true],
  [['ctrl', 'shift', 'n'], true],
  [['f6'], true],
  [['ctrl', 'a'], false],
  [['enter'], false],
] as const)('it tells whether %j reaches the address bar', (chord, expected) => {
  expect(isAddressBarChord(chord)).toBe(expected);
});
