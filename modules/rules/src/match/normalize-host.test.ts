import { expect, test } from 'bun:test';
import { normalizeHost } from './normalize-host.ts';

test.each([
  ['Shop.Example', 'shop.example'],
  ['shop.example.', 'shop.example'],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['*.bücher.example', '*.xn--bcher-kva.example'],
  ['192.168.1.20', '192.168.1.20'],
  ['[2001:DB8::7]', '[2001:db8::7]'],
])('it writes the host %s as %s', (written, host) => {
  expect(normalizeHost(written)).toBe(host);
});
