import { expect, test } from 'bun:test';
import { secrets } from '@heynixie/secrets';
import { makeGuestScan } from './make-guest-scan.ts';

test.each([
  { part: 'address', request: { url: 'http://pages.test/?q=marrowfat-kept-7' }, isPage: true },
  { part: 'headers', request: { headers: 'X-Note: marrowfat-kept-7' }, isPage: true },
  { part: 'body', request: { body: 'marrowfat-kept-7' }, isPage: false },
])('it refuses a request with a kept value in its $part', (row) => {
  const vault = secrets.create({
    send: () => Promise.reject(new Error('the test sends nothing')),
    alsoKnown: new Set(['marrowfat-kept-7']),
  });

  const found = makeGuestScan(vault.scanText)({
    url: 'http://pages.test/',
    headers: '',
    body: '',
    isPage: row.isPage,
    ...row.request,
  });

  expect(found).toStrictEqual({ rule: 'kept' });
});

test('it looks for the public shapes of keys in all but the traffic of a page', () => {
  const asked: boolean[] = [];

  const scan = makeGuestScan((_text, options) => {
    asked.push(options.shapes);

    return null;
  });

  const request = { url: 'http://pages.test/', headers: '', body: '' };
  const found = [scan({ ...request, isPage: true }), scan({ ...request, isPage: false })];

  expect({ found, asked }).toStrictEqual({
    found: [null, null],
    asked: [false, false, false, true, true, true],
  });
});
