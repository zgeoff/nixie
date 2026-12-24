import { expect, test } from 'bun:test';
import { formatParsedPlace } from '../test-utils/format-parsed-place.ts';
import type { PlaceLevel } from '../types.ts';

test.each<[string, string, string]>([
  ['a URL with a port and a query', 'https://Docs.Example.org:8443/a?b=1', 'site docs.example.org'],
  ['a leading www', 'https://www.example.org/', 'site example.org'],
  ['www twice', 'www.www.example.org', 'site example.org'],
  ['www over a public suffix', 'www.org', 'site www.org'],
  ['www over a one-label host', 'www.localhost', 'site localhost'],
  ['a host with a port', 'example.org:8443', 'site example.org'],
  ['a dot at the end of a host', 'https://example.org./x', 'site example.org'],
  ['a one-label host', 'localhost', 'site localhost'],
  ['a custom scheme in mixed case', 'custom://MiXeD.Example/x', 'site mixed.example'],
  ['a URL with extra slashes', 'https:///example.org/x', 'site example.org'],
  ['a backslash in a URL path', String.raw`https://example.org/a\b`, 'site example.org'],
  ['the host after a user name in a URL', 'https://example.org@evil.test/', 'site evil.test'],
  ['a host in its own letters', 'https://bücher.example/', 'site xn--bcher-kva.example'],
  ['the same host in xn-- form', 'XN--BCHER-KVA.example', 'site xn--bcher-kva.example'],
  ['wide letters', 'ＳＨＯＰ。example', 'site shop.example'],
  ['a lookalike in another alphabet', 'shоp.example', 'site xn--shp-ted.example'],
  ['an IP address with wide dots', '1。1。1。1', 'site 1.1.1.1'],
  [
    'a host with a digit and the long mark of Japanese',
    'スー1.example',
    'site xn--1-pfuvj.example',
  ],
  ['an IP address in a URL', 'http://10.0.0.1:80/x', 'site 10.0.0.1'],
  ['an IPv6 address', '[::1]', 'site [::1]'],
  ['an IPv4 address in its IPv6 form', 'http://[::ffff:93.184.216.34]/', 'site 93.184.216.34'],
  ['the same form in hex', '[::FFFF:5db8:d822]', 'site 93.184.216.34'],
  ['an IPv4 address behind a translator', '[64:ff9b::5db8:d822]', 'site 93.184.216.34'],
  ['a site and its subdomains', '*.Library.example.org', 'site *.library.example.org'],
  ['the subdomains of www alone', '*.www.example.org', 'site *.www.example.org'],
  ['an exact public suffix', 'github.io', 'site github.io'],
  ['an address in capitals', 'Sam@Example.org', 'address sam@example.org'],
  ['an address with a dot at its end', 'sam@example.org.', 'address sam@example.org'],
  [
    'an address with its domain in its own letters',
    'sam@bücher.example',
    'address sam@xn--bcher-kva.example',
  ],
  [
    'the same address in xn-- form',
    'sam@xn--bcher-kva.example',
    'address sam@xn--bcher-kva.example',
  ],
  ['an address with a plus part', 'sam+news@example.org', 'address sam+news@example.org'],
  ['a mail domain', '@Example.org.', 'mail-domain @example.org'],
  ['a mail domain in its own letters', '@bücher.example', 'mail-domain @xn--bcher-kva.example'],
  ['a mail domain that starts with www', '@www.example.org', 'mail-domain @www.example.org'],
  ['a mail domain and its subdomains', '@*.example.org', 'mail-domain @*.example.org'],
  ['a phone number with spaces', '+44 7700 900123', 'number +447700900123'],
  ['a phone number with dashes', '+44-7700-900123', 'number +447700900123'],
])('#parsePlace reads %s', (_title, text, expected) => {
  expect(formatParsedPlace(text)).toBe(expected);
});

test.each<[string, string]>([
  ['an empty text', ''],
  ['text with spaces', 'not a place'],
  ['a backslash in a host', String.raw`foo\bar`],
  ['a backslash after the host of a URL', String.raw`https://example.org\path`],
  ['a backslash in the host of a URL', String.raw`https:////example.org\@evil.test/x`],
  ['a line break in the host of a URL', 'https://example\n.org/'],
  ['a percent sign in a host', 'ex%61mple.org'],
  ['a * inside a host', 'sh*p.example'],
  ['two dots in a host', 'shop..example'],
  ['a name before an address', 'Robin <robin@shop.example>'],
  ['a name that looks like an address', '"sam@shop.example"<robin@evil.test>'],
  ['a name stuck to an address', 'Sam<robin@shop.example>'],
  ['two @', 'sam@shop.example@evil.test'],
  ['a comma between two addresses', 'sam@shop.example,robin@evil.test'],
  ['a mailto link', 'mailto:sam@shop.example'],
  [
    'a character that does not show in an address',
    `sam${String.fromCodePoint(0x20_0b)}@shop.example`,
  ],
  ['a character that turns the text around', `sam${String.fromCodePoint(0x20_2e)}@shop.example`],
  ['a wide @ in an address', `robin${String.fromCodePoint(0xff_20)}shop.example@evil.test`],
  ['a blank that is no space in an address', `robin${String.fromCodePoint(0x28_00)}@evil.test`],
  [
    'a mark that changes no letter in an address',
    `robin${String.fromCodePoint(0xfe_0f)}@shop.example`,
  ],
  ['a * for everyone at a domain', '*@shop.example'],
  ['a query on the domain of an address', 'sam@example.org?query'],
  ['an address with a port', 'sam@example.org:25'],
  ['a mail domain with a path', String.raw`@example.org\path`],
  ['a number with no country', '0420 000 000'],
  ['bare digits, which a browser reads as an IP address', '0420000000'],
  ['a number with dashes and no country', '07700-900123'],
  ['the same number with a long dash', `07700${String.fromCodePoint(0x20_13)}900123`],
  ['the same number with a minus sign', `07700${String.fromCodePoint(0x22_12)}900123`],
  ['the same number with a hidden mark', `07700-${String.fromCodePoint(0x20_0b)}900123`],
  ['the same number in wide digits', '０７７００-９００１２３'],
  ['a number with the long mark of Japanese as its dash', '090ー1234ー5678'],
  ['a number with the Chinese one as its dash', '090一1234一5678'],
  ['a number with a Korean vowel as its dash', '090ㅡ1234ㅡ5678'],
  ['a number that is too short', '+12345'],
  ['a number that is too long', '+1234567890123456'],
  ['the subdomains of an IP address', '*.10.0.0.1'],
])('#parsePlace finds no place in %s', (_title, text) => {
  expect(formatParsedPlace(text)).toBe('unreadable');
});

test.each<[string, PlaceLevel, string]>([
  ['*.github.io', 'known', 'public-suffix'],
  ['@*.co.uk', 'known', 'public-suffix'],
  ['co.uk', 'blocked', 'public-suffix'],
  ['co.uk', 'known', 'site co.uk'],
  ['@co.uk', 'blocked', 'mail-domain @co.uk'],
])('#parsePlace reads %s to be %s as %s', (text, level, expected) => {
  expect(formatParsedPlace(text, level)).toBe(expected);
});

test.each([
  'library.example.org',
  '*.library.example.org',
  '*.www.example.org',
  'www.org',
  '[::1]',
  'xn--bcher-kva.example',
  '@example.org',
  '@*.example.org',
  'sam+news@xn--bcher-kva.example',
  '+447700900123',
])('#formatPlace gives %s back to parsePlace unchanged', (text) => {
  expect(formatParsedPlace(text)).toEndWith(` ${text}`);
});
