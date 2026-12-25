import { expect, test } from 'bun:test';
import { buildPageKey } from './build-page-key.ts';

test.each([
  ['a URL with a fragment', 'https://harbour.test/ferries#nine', 'https://harbour.test/ferries'],
  ['a bare host', 'https://harbour.test', 'https://harbour.test/'],
  ['an upper-case host', 'https://HARBOUR.test/a?b=1', 'https://harbour.test/a?b=1'],
])('it prints %s as the parser does, with no fragment', (_name, url, expected) => {
  expect(buildPageKey(url)).toBe(expected);
});
