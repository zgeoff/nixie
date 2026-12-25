import { expect, test } from 'bun:test';
import { parseHost } from './parse-host.ts';

test.each<[string, string, string]>([
  ['a URL with a port and a query', 'https://Docs.Example.org:8443/a?b=1', 'docs.example.org'],
  ['a host with a port', 'example.org:8443', 'example.org'],
  ['a dot at the end of a host', 'https://example.org./x', 'example.org'],
  ['a one-label host', 'localhost', 'localhost'],
  ['a leading www', 'https://www.example.org/', 'example.org'],
  ['www over a one-label host', 'www.localhost', 'localhost'],
  ['www over a public suffix', 'www.org', 'www.org'],
  ['www twice', 'www.www.example.org', 'www.example.org'],
  ['a custom scheme in mixed case', 'custom://MiXeD.Example/x', 'mixed.example'],
  ['a custom scheme with a split letter', 'custom://e\u{301}.example/x', 'e%cc%81.example'],
  ['a URL with extra slashes', 'https:///example.org/x', 'example.org'],
  ['a backslash in a URL path', String.raw`https://example.org/a\b`, 'example.org'],
  ['a user name in a URL', 'https://example.org@evil.test/', 'evil.test'],
  ['a host in its own letters', 'https://bücher.example/', 'xn--bcher-kva.example'],
  ['the same host in split letters', 'bu\u{308}cher.example', 'xn--bcher-kva.example'],
  ['a lookalike in another alphabet', 'sh\u{43E}p.example', 'xn--shp-ted.example'],
  ['an IP address', 'http://10.0.0.1:80/x', '10.0.0.1'],
  ['an IPv6 address', 'http://[::1]:80/x', '[::1]'],
])('#parseHost reads %s', (_title, text, expected) => {
  expect(parseHost(text)).toBe(expected);
});

test.each<[string, string]>([
  ['an empty text', ''],
  ['text with spaces', 'not a place'],
  ['an address', 'sam@example.org'],
  ['a backslash in a host', String.raw`foo\bar`],
  ['a backslash after the host of a URL', String.raw`https://example.org\path`],
  ['a backslash in the host of a URL', String.raw`https://example.org\@evil.test/x`],
  ['the same with extra slashes', String.raw`https:////example.org\@evil.test/x`],
  ['a host that is only a dot', 'https://./'],
])('#parseHost finds no host in %s', (_title, text) => {
  expect(parseHost(text)).toBeNull();
});
