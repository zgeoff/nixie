import { expect, test } from 'bun:test';
import { getScriptCheckPath } from './get-script-check-path.ts';

test.each([
  ['file:///srv/src/check/get-script-check-path.ts', '/srv/src/check/script-check.ts'],
  ['file:///app/main.js', '/app/script-check.js'],
])('it finds the program beside %s', (moduleURL, path) => {
  expect(getScriptCheckPath(moduleURL)).toBe(path);
});
