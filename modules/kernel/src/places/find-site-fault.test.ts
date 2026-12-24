import { expect, test } from 'bun:test';
import { findSiteFault } from './find-site-fault.ts';

test.each([
  ['host', 'shop.example'],
  ['host', 'xn--bcher-kva.example'],
  ['host', '127.0.0.1'],
  ['host', '[2001:db8::7]'],
  ['payment-frame', 'https://pay.example'],
  ['payment-frame', 'https://pay.example:8443'],
  ['origin', 'http://192.168.1.20:11434'],
  ['origin', 'dock'],
  ['address', 'Robin@POST.example'],
])('it finds no fault in the %s %s', (kind, id) => {
  expect(findSiteFault({ kind, id })).toBeNull();
});

test.each([
  ['capitals', 'SHOP.example'],
  ['a dot at its end', 'shop.example.'],
  ['a slash at its end', 'shop.example/'],
  ['the usual port', 'shop.example:443'],
  ['another port', 'shop.example:8443'],
  ['a user name', 'good.example@shop.example'],
  ['letters outside ASCII', 'bücher.example'],
  ['wide letters', 'ｓhop.example'],
  ['an escaped letter', '%73hop.example'],
  ['a tab inside', 'shop\t.example'],
  ['a space after it', 'shop.example '],
  ['an IPv4 address as one number', '2130706433'],
  ['an IPv4 address in hexadecimal', '0x7f.1'],
  ['a long IPv6 address', '[2001:db8:0:0:0:0:0:7]'],
  ['a wildcard', '*.shop.example'],
  ['a scheme', 'https://shop.example'],
  ['no text', ''],
])('it finds a fault in a host with %s', (_name, id) => {
  expect(findSiteFault({ kind: 'host', id })).toBeString();
});

test.each([
  ['capitals', 'https://PAY.example'],
  ['a capital in the scheme', 'HTTPS://pay.example'],
  ['a dot at its end', 'https://pay.example.'],
  ['a slash at its end', 'https://pay.example/'],
  ['the usual port', 'https://pay.example:443'],
  ['a user name', 'https://shop.example@pay.example'],
  ['letters outside ASCII', 'https://bücher.example'],
  ['an escaped letter', 'https://%70ay.example'],
  ['a line break inside', 'https://pay\n.example'],
  ['a space before it', ' https://pay.example'],
  ['an IPv4 address as one number', 'https://2130706433'],
  ['the scheme of a socket', 'wss://pay.example'],
  ['a query', 'https://pay.example?a=1'],
])('it finds a fault in a payment frame or an origin with %s', (_name, id) => {
  expect({
    frame: findSiteFault({ kind: 'payment-frame', id }),
    origin: findSiteFault({ kind: 'origin', id }),
  }).toStrictEqual({ frame: expect.any(String), origin: expect.any(String) });
});

test('it finds a fault in a payment frame that is no URL', () => {
  expect(findSiteFault({ kind: 'payment-frame', id: 'pay.example' })).toBeString();
});
