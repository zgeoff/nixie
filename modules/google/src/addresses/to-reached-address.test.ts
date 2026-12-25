import { expect, test } from 'bun:test';
import { toReachedAddress } from './to-reached-address.ts';
import { toSentAddress } from './to-sent-address.ts';

test.each([
  ['Sam@Example.org', 'sam@example.org', 'sam@example.org'],
  ['sam@example.org.', 'sam@example.org', 'sam@example.org'],
  ['Sam@BÜCHER.example', 'sam@bücher.example', 'sam@xn--bcher-kva.example'],
  ['sam@xn--bcher-kva.example.', 'sam@bücher.example', 'sam@xn--bcher-kva.example'],
])('it reads %j in one form, and sends to the ASCII form of it', (text, address, sent) => {
  const reached = toReachedAddress(text);

  expect(reached).toBe(address);
  expect(toSentAddress(reached ?? '')).toBe(sent);
});

test.each([
  ['other letters before the @', 'zoë@example.org'],
  ['a name around it', 'Sam <sam@example.org>'],
  ['a second address', 'sam@example.org,eve@example.org'],
  ['a line break', 'sam@example.org\r\nBcc: eve@example.org'],
  ['no dot in its domain', 'sam@localhost'],
  ['an IP address for a domain', 'sam@[::1]'],
  ['no address', 'example.org'],
])('it takes no address with %s', (_name, text) => {
  expect(toReachedAddress(text)).toBeNull();
});
