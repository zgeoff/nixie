import { expect, test } from 'bun:test';
import { isBrowserPage } from './is-browser-page.ts';

test.each([
  ['chrome://history/', true],
  ['devtools://devtools/bundled/inspector.html', true],
  ['chrome://newtab/', false],
  ['chrome://new-tab-page/', false],
  ['https://tide.example/', false],
  ['about:blank', false],
])('it tells of %p whether the browser wrote the page: %p', (address, expected) => {
  expect(isBrowserPage(address)).toBe(expected);
});
