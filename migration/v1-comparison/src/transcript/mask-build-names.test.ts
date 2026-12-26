import { expect, test } from 'bun:test';
import { maskBuildNames } from './mask-build-names.ts';

test.each([
  [
    '- nixie version: 1.4.0\n- Model: orchard-large\n- Pinned memory: 0 items',
    '- nixie version: <version>\n- Model: <model>\n- Pinned memory: 0 items',
  ],
  ['- nixie version: 1.4.0-rc.1', '- nixie version: <version>'],
  ['The pump is on version 1.4.0', 'The pump is on version 1.4.0'],
])('it masks only the version and the model of a status line in %p', (text, expected) => {
  expect(maskBuildNames(text)).toBe(expected);
});
