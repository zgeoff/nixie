import { expect, test } from 'bun:test';
import { parseAddress } from './parse-address.ts';

test.each<[string, string, string]>([
  ['an address in any capitals', 'Sam@Example.org', 'sam@example.org'],
  ['an address with a space around it', ' sam@example.org ', 'sam@example.org'],
  ['an address with a dot at its end', 'sam@example.org.', 'sam@example.org'],
  ['an address with a plus part', 'sam+news@example.org', 'sam+news@example.org'],
  ['an address in split letters', 'zoe\u{308}@example.org', 'zo\u{EB}@example.org'],
  ['a capital in split letters', 'J\u{30C}im@example.org', '\u{1F0}im@example.org'],
  ['a domain in its own letters', 'sam@Bücher.example', 'sam@bücher.example'],
  ['a domain in the xn-- form', 'sam@xn--bcher-kva.example', 'sam@bücher.example'],
  [
    'a capitalised address with a final dot and spaces',
    ' PRESS@BÜCHER.EXAMPLE. ',
    'press@bücher.example',
  ],
  ['a domain in the uppercase xn-- form', 'press@XN--BCHER-KVA.EXAMPLE', 'press@bücher.example'],
  ['a domain that is an IP address', 'sam@[::1]', 'sam@[::1]'],
])('#parseAddress reads %s', (_title, text, expected) => {
  expect(parseAddress(text)).toBe(expected);
});

test.each<[string, string]>([
  ['an empty text', ''],
  ['a host', 'example.org'],
  ['a mail domain', '@example.org'],
  ['a name around an address', 'Robin <robin@shop.example>'],
  ['two @', 'sam@shop.example@evil.test'],
  ['a mailto link', 'mailto:sam@shop.example'],
  ['a slash before the @', 'shop.example/sam@shop.example'],
  ['a query on the domain', 'sam@example.org?query'],
  ['a domain that is only a dot', 'sam@.'],
])('#parseAddress finds no address in %s', (_title, text) => {
  expect(parseAddress(text)).toBeNull();
});
