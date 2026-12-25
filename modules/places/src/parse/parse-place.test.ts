import { expect, test } from 'bun:test';
import { formatParsedPlace } from '../test-utils/format-parsed-place.ts';

test.each<[string, string, string]>([
  ['a URL with a port and a path', 'https://www.Shop.example:8443/cart', 'site shop.example'],
  ['a host', 'library.example.org', 'site library.example.org'],
  ['www typed on a site', 'www.example.org', 'site example.org'],
  ['www over a public suffix', 'www.org', 'site www.org'],
  ['www over a one-label host', 'www.localhost', 'site localhost'],
  ['a custom scheme in mixed case', 'custom://MiXeD.Example', 'site mixed.example'],
  ['a host with a word before its port', 'chatty:51234', 'site chatty'],
  ['a lookalike in another alphabet', 'sh\u{43E}p.example', 'site xn--shp-ted.example'],
  ['an IPv6 address', '[::1]', 'site [::1]'],
  ['a site and its subdomains', '*.Library.example.org', 'site *.library.example.org'],
  ['a one-label host and its subdomains', '*.localhost', 'site *.localhost'],
  ['the subdomains of a site with www', '*.www.example.org', 'site *.example.org'],
  ['an exact public suffix', 'github.io', 'site github.io'],
  ['an address', 'Sam@Example.org.', 'address sam@example.org'],
  ['an address with a plus part', 'sam+news@example.org', 'address sam+news@example.org'],
  ['a mail domain', '@Example.org.', 'mail-domain @example.org'],
  ['a mail domain that starts with www', '@www.example.org', 'mail-domain @www.example.org'],
  ['a mail domain and its subdomains', '@*.example.org', 'mail-domain @*.example.org'],
  ['a mail domain in the xn-- form', '@xn--bcher-kva.example', 'mail-domain @bücher.example'],
  ['the mail domain of a public suffix', '@co.uk', 'mail-domain @co.uk'],
  ['a phone number with spaces', '+44 7700 900123', 'number +447700900123'],
  ['a phone number with dashes', '+44-7700-900123', 'number +447700900123'],
])('#parsePlace reads %s', (_title, text, expected) => {
  expect(formatParsedPlace(text)).toBe(expected);
});

test.each<[string, string]>([
  ['an empty text', ''],
  ['text with spaces', 'not a place'],
  ['www twice', 'www.www.example.org'],
  ['a name around an address', 'Robin <robin@shop.example>'],
  ['a backslash in the host of a URL', String.raw`https://example.org\@evil.test/x`],
  ['a query on the domain of an address', 'sam@example.org?query'],
  ['a mail domain with a query', '@example.org?query'],
  ['a mail domain with a fragment', '@example.org#top'],
  ['a mail domain with a backslash', String.raw`@example.org\path`],
  ['a number with no country', '0420 000 000'],
])('#parsePlace finds no place in %s', (_title, text) => {
  expect(formatParsedPlace(text)).toBe('unreadable');
});

test.each(['*.github.io', '@*.co.uk'])(
  '#parsePlace refuses %s, which covers a whole public suffix',
  (text) => {
    expect(formatParsedPlace(text)).toBe('public-suffix');
  },
);

test.each([
  'library.example.org',
  '*.library.example.org',
  'www.org',
  '[::1]',
  'xn--bcher-kva.example',
  '@example.org',
  '@*.example.org',
  '@bücher.example',
  'sam+news@example.org',
  '+447700900123',
])('#formatPlace gives %s back to parsePlace unchanged', (text) => {
  expect(formatParsedPlace(text)).toEndWith(` ${text}`);
});
