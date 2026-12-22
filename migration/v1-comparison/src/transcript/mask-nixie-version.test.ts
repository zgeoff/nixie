import { expect, test } from 'bun:test';
import { maskNixieVersion } from './mask-nixie-version.ts';

test.each([
  [
    '- nixie version: 1.4.0\n- Model: orchard-large',
    '- nixie version: <version>\n- Model: orchard-large',
  ],
  ['- nixie version: 1.4.0-rc.1', '- nixie version: <version>'],
  ['The pump is on version 1.4.0', 'The pump is on version 1.4.0'],
])('it masks only the version of nixie in %p', (text, expected) => {
  expect(maskNixieVersion(text)).toBe(expected);
});
