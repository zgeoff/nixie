import { expect, test } from 'bun:test';
import { parseRequestCookies } from './parse-request-cookies';

test('it splits the Cookie header out of the headers and keeps the request line, other headers and body', () => {
  expect(
    parseRequestCookies(
      'GET https://shop.test/cart\naccept: text/html\ncookie: cart=c1; theme=dark\nreferer: https://shop.test/\n\nbody',
    ),
  ).toStrictEqual({
    rest: 'GET https://shop.test/cart\naccept: text/html\nreferer: https://shop.test/\n\nbody',
    cookies: 'cookie: cart=c1; theme=dark',
  });
});

test('it keeps a body line that starts like a Cookie header in the rest', () => {
  expect(
    parseRequestCookies('POST https://shop.test/notes\naccept: */*\n\ncookie: note=c2'),
  ).toStrictEqual({
    rest: 'POST https://shop.test/notes\naccept: */*\n\ncookie: note=c2',
    cookies: '',
  });
});

test('it reads a Cookie header name in any case', () => {
  expect(parseRequestCookies('GET https://shop.test/\nCookie: cart=c3\n\n')).toStrictEqual({
    rest: 'GET https://shop.test/\n\n',
    cookies: 'Cookie: cart=c3',
  });
});
