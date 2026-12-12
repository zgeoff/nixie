import { expect, test } from 'bun:test';
import { parseProxyCookies } from './parse-proxy-cookies';

test.each([
  ['first', 'Cookie: cart=c1\nHost: shop.test\naccept: */*\n\nbody'],
  ['between others', 'Host: shop.test\nCookie: cart=c1\naccept: */*\n\nbody'],
  ['last', 'Host: shop.test\naccept: */*\nCookie: cart=c1\n\nbody'],
])('it splits out a Cookie header that comes %s', (_position, text) => {
  expect(parseProxyCookies(text)).toStrictEqual({
    rest: 'Host: shop.test\naccept: */*\n\nbody',
    cookies: 'Cookie: cart=c1',
  });
});

test('it keeps a body line that starts like a Cookie header in the rest', () => {
  expect(parseProxyCookies('Host: shop.test\n\ncookie: note=c2')).toStrictEqual({
    rest: 'Host: shop.test\n\ncookie: note=c2',
    cookies: null,
  });
});
