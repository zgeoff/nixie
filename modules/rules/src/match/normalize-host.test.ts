import { expect, test } from 'bun:test';
import { normalizeHost } from './normalize-host.ts';

test.each([
  ['Shop.Example', 'shop.example'],
  ['shop.example.', 'shop.example'],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['*.bücher.example', '*.xn--bcher-kva.example'],
  ['192.168.1.20', '192.168.1.20'],
  ['[2001:DB8::7]', '[2001:db8::7]'],
  ['[2001:db8:0:0:0:0:0:7]', '[2001:db8::7]'],
  ['2130706433', '127.0.0.1'],
  ['0x7f.1', '127.0.0.1'],
  ['192.168.*', '192.168.*'],
  ['ｓhop.example', 'shop.example'],
  ['shop.example。', 'shop.example'],
  ['*ücher.example', '*ücher.example'],
  ['shop.example/pay', 'shop.example/pay'],
  ['bücher.example/pay', 'bücher.example/pay'],
  ['good.example@shop.example', 'good.example@shop.example'],
  ['%73hop.example', '%73hop.example'],
  ['shop.example:443', 'shop.example:443'],
])('it writes the host %s as %s', (written, host) => {
  expect(normalizeHost(written)).toBe(host);
});
