import { expect, test } from 'bun:test';
import { parseProxyHead } from './parse-proxy-head.ts';

test('it cuts spaces and tabs from around a value, and keeps any other blank in it', () => {
  const head = parseProxyHead('GET / HTTP/1.1\r\nX-Note: \tpeas \r\nContent-Length:\u{A0}5');

  expect(head).toStrictEqual({
    method: 'GET',
    target: '/',
    headers: [
      { name: 'x-note', value: 'peas', line: 'X-Note: \tpeas ' },
      { name: 'content-length', value: '\u{A0}5', line: 'Content-Length:\u{A0}5' },
    ],
  });
});
