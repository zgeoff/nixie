import { expect, test } from 'bun:test';
import type { PausedRequest } from './pick-paused-verdict.ts';
import { pickPausedVerdict } from './pick-paused-verdict.ts';

function setupTest() {
  const paused: PausedRequest = {
    url: 'https://shop.example/cart?step=2',
    method: 'GET',
    headers: { Accept: '*/*', Cookie: 'cart=c1' },
    hasBody: false,
    bodyParts: [],
  };

  return { paused, toBase64: (text: string) => Buffer.from(text, 'latin1').toString('base64') };
}

test('it gives the scan the method, the address, every header and the body', () => {
  const ctx = setupTest();

  expect(
    pickPausedVerdict({
      ...ctx.paused,
      method: 'POST',
      hasBody: true,
      bodyParts: [ctx.toBase64('a=1&'), ctx.toBase64('b=2')],
    }),
  ).toStrictEqual({
    kind: 'leaving',
    isEncrypted: true,
    request: {
      url: 'https://shop.example/cart?step=2',
      headers: 'POST /cart?step=2\r\nHost: shop.example\r\nAccept: */*\r\nCookie: cart=c1',
      body: 'a=1&b=2',
    },
  });
});

test('it gives the scan a body that is no UTF-8 in both readings', () => {
  const ctx = setupTest();

  expect(
    pickPausedVerdict({
      ...ctx.paused,
      method: 'POST',
      hasBody: true,
      bodyParts: [ctx.toBase64('\u{FF}marlow')],
    }),
  ).toMatchObject({ request: { body: '\u{FFFD}marlow\0\u{FF}marlow' } });
});

test('it says that a plain request is not encrypted', () => {
  const ctx = setupTest();

  expect(pickPausedVerdict({ ...ctx.paused, url: 'http://shop.example/' })).toMatchObject({
    kind: 'leaving',
    isEncrypted: false,
  });
});

test.each([
  { title: 'a file beside a text field', bodyParts: ['YQ==', undefined, 'Yg=='], body: 'ab' },
  { title: 'a body of no known parts', bodyParts: [], body: '' },
])('it scans the available bytes before sending $title', (row) => {
  const ctx = setupTest();

  expect(
    pickPausedVerdict({ ...ctx.paused, method: 'POST', hasBody: true, bodyParts: row.bodyParts }),
  ).toStrictEqual({
    kind: 'leaving',
    isEncrypted: true,
    request: {
      url: 'https://shop.example/cart?step=2',
      headers: 'POST /cart?step=2\r\nHost: shop.example\r\nAccept: */*\r\nCookie: cart=c1',
      body: row.body,
    },
  });
});

test.each([
  { title: 'a service worker', change: { headers: { 'Service-Worker': 'script' } } },
  { title: 'a name and password', change: { url: 'https://fern:moss@shop.example/' } },
  {
    title: 'a password in another spelling',
    change: { url: String.raw`HTTPS:\\%66ern:moss@shop.example` },
  },
  { title: 'an address that is no web address', change: { url: 'file:///etc/passwd' } },
  { title: 'an address that cannot be read', change: { url: 'https://' } },
])('it refuses a request with $title', (row) => {
  const ctx = setupTest();

  expect(pickPausedVerdict({ ...ctx.paused, ...row.change })).toStrictEqual({
    kind: 'unreadable',
  });
});

test.each(['data:text/html,hello', 'blob:https://shop.example/1', 'about:blank'])(
  'it leaves %s alone, because it goes nowhere',
  (url) => {
    const ctx = setupTest();

    expect(pickPausedVerdict({ ...ctx.paused, url })).toStrictEqual({ kind: 'local' });
  },
);
