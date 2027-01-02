import { expect, test } from 'bun:test';
import { buildTestBrowsers } from './build-test-browsers.ts';

test('it has no address to return to, with overrides on top', () => {
  const built = buildTestBrowsers({ sessionType: 'porch.session' });

  expect(built).toStrictEqual({
    isSessionOpen: expect.any(Function),
    sessionType: 'porch.session',
    returnURL: null,
  });
});
