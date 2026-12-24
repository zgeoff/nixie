import { expect, test } from 'bun:test';
import type { PausedRequest } from './pick-paused-verdict.ts';
import { pickPausedVerdict } from './pick-paused-verdict.ts';

function setupTest() {
  const paused: PausedRequest = {
    url: 'https://shop.example/cart?step=2',
    method: 'GET',
    headers: { Accept: '*/*', Cookie: 'cart=c1' },
    isPageLoad: false,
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
  { title: 'a file in its body', change: { hasBody: true, bodyParts: ['YQ==', undefined] } },
  { title: 'a body of no known parts', change: { hasBody: true, bodyParts: [] } },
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
    kind: 'refused',
    refusal: 'unreadable',
  });
});

test.each([
  { title: 'another origin', origin: 'https://other.example' },
  { title: 'another port of the site', origin: 'https://shop.example:8443' },
  { title: 'an origin that a redirect hid', origin: 'null' },
])('it refuses a form that posts from $title', (row) => {
  const ctx = setupTest();

  expect(
    pickPausedVerdict({
      ...ctx.paused,
      method: 'POST',
      isPageLoad: true,
      headers: { Origin: row.origin },
    }),
  ).toStrictEqual({ kind: 'refused', refusal: 'posts-elsewhere' });
});

test('it lets a form post to its own origin, whatever the spelling of the address', () => {
  const ctx = setupTest();

  expect(
    pickPausedVerdict({
      ...ctx.paused,
      url: 'HTTPS://SHOP.example:443/cart',
      method: 'POST',
      isPageLoad: true,
      headers: { Origin: 'https://shop.example' },
    }),
  ).toMatchObject({ kind: 'leaving' });
});

test.each(['data:text/html,hello', 'blob:https://shop.example/1', 'about:blank'])(
  'it leaves %s alone, because it goes nowhere',
  (url) => {
    const ctx = setupTest();

    expect(pickPausedVerdict({ ...ctx.paused, url })).toStrictEqual({ kind: 'local' });
  },
);
