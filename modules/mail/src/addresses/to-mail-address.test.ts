import { expect, test } from 'bun:test';
import { toMailAddress } from './to-mail-address.ts';

test.each([
  ['Sam@Example.ORG', 'sam@example.org'],
  ['sam+shop@xn--bcher-kva.example', 'sam+shop@xn--bcher-kva.example'],
])('it writes %s in its one form', (text, address) => {
  expect(toMailAddress(text)).toBe(address);
});

test.each([
  'sam',
  'sam@example',
  'sam@example.org.',
  'sam@bücher.example',
  'sam@example.org\r\nBcc: lee@example.org',
  'Sam <sam@example.org>',
  ' sam@example.org',
  'sam@example.org,lee@example.org',
  `${'s'.repeat(65)}@example.org`,
  '\u{FF53}am@example.org',
  'sam/shop@example.org',
  'sam*shop@example.org',
  'sam@xn--a.example',
  'sam@192.0.2.1',
  'sam@example.0x1',
])('it takes %j for no address', (text) => {
  expect(toMailAddress(text)).toBeNull();
});
