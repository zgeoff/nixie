import { expect, test } from 'bun:test';
import { isUnitTestPath } from './is-unit-test-path.ts';

test.each([
  ['modules/a/src/parse-thing.test.ts', true],
  ['apps/web/src/button.test.tsx', true],
  ['modules/a/src/start-thing.heavy.test.ts', false],
  ['modules/a/src/page.browser.test.ts', false],
  ['apps/server/e2e/journey.test.ts', false],
  ['research/spike/check.test.ts', false],
  ['modules/a/src/parse-thing.ts', false],
])('it says whether %s is a unit test: %p', (path, expected) => {
  expect(isUnitTestPath(path)).toBe(expected);
});
