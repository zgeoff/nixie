import { expect, test } from 'bun:test';
import { toMailAddress } from './to-mail-address.ts';

test.each([
  ['Sam@Example.ORG', 'sam@example.org'],
  ['sam+shop@xn--bcher-kva.example', 'sam+shop@xn--bcher-kva.example'],
  ["o'neil_!#$%&=?^`{|}~-.x@example.org", "o'neil_!#$%&=?^`{|}~-.x@example.org"],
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
  'sam@lee@example.org',
  '"sam"@example.org',
  'sam@[10.0.0.1]',
  `${'s'.repeat(65)}@example.org`,
  `sam@${'long-label.'.repeat(24)}example`,
  '\u{FF53}am@example.org',
])('it takes %j for no address', (text) => {
  expect(toMailAddress(text)).toBeNull();
});

// The lists of places read neither sign, so a rule could not tell whether such an address is on one.
test.each(['sam/shop@example.org', 'sam*shop@example.org'])(
  'it takes %s for no address, because no list of places can hold it',
  (text) => {
    expect(toMailAddress(text)).toBeNull();
  },
);

test.each(['sam@1.2.3', 'sam@0x7f.1', 'sam@xn--a.example'])(
  'it takes %s for no address, because its domain reads as another or as none',
  (text) => {
    expect(toMailAddress(text)).toBeNull();
  },
);
