import { expect, test } from 'bun:test';
import { normalizeMailHost } from './normalize-mail-host.ts';

test.each<[string, string, string]>([
  ['a domain in capitals', 'Shop.Example', 'shop.example'],
  ['a domain with a dot at its end', 'shop.example.', 'shop.example'],
  ['the xn-- form', 'XN--Bcher-kva.example', 'bücher.example'],
  ['a domain in its own letters', 'Bücher.example', 'bücher.example'],
  ['a domain in split letters', 'bu\u{308}cher.example', 'bücher.example'],
  ['wide letters', '\u{FF53}hop.example', 'shop.example'],
  ['the dot of another script', 'shop\u{3002}example\u{3002}', 'shop.example'],
  ['a soft hyphen', 'sh\u{AD}op.example', 'shop.example'],
  ['an IPv6 address', '[2001:DB8:0::7]', '[2001:db8::7]'],
  ['a port after it', 'Shop.example:25', 'shop.example:25'],
  ['an escape in it', 'sh%6Fp.example', 'sh%6fp.example'],
  ['a letter that would read as a star', '\u{FF0A}.example', '\u{FF0A}.example'],
])('#normalizeMailHost writes %s in the one form', (_title, text, expected) => {
  expect(normalizeMailHost(text)).toBe(expected);
});
