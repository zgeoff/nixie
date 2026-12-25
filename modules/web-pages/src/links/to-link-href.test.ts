import { expect, test } from 'bun:test';
import { toLinkHref } from './to-link-href.ts';

test.each([
  ['HTTPS://Tides.test', 'https://tides.test/'],
  ['https://tides.test/ebb é', 'https://tides.test/ebb%20%C3%A9'],
  ['https://gate:marrow@Tides.test/ebb', 'https://gate:marrow@tides.test/ebb'],
  ['tides', 'tides'],
])('it writes %p as %p', (url, href) => {
  expect(toLinkHref(url)).toBe(href);
});
