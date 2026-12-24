import { parseContact } from '@heynixie/kernel';

export type ParsedServerAddress =
  | { readonly kind: 'parsed'; readonly url: string }
  | { readonly kind: 'invalid'; readonly reason: string };

// A server on nixie's own machine, whose requests never leave it.
const LOOPBACK = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/u;

// The one reader of an address that the user typed. It gives the address in the one form that is
// then kept, shown and used. A reason never repeats a part of the address,
// which can hold a secret.
export function parseServerAddress(text: string): ParsedServerAddress {
  const url = URL.parse(text);

  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { kind: 'invalid', reason: 'write a web address, such as https://garden.example/mcp' };
  }

  // An empty query or fragment leaves its mark in the address alone.
  if (url.username !== '' || url.password !== '' || /[?#]/u.test(url.href)) {
    return {
      kind: 'invalid',
      reason: 'write the address with no user name, password, query or fragment',
    };
  }

  if (url.protocol === 'http:' && !LOOPBACK.test(url.hostname)) {
    return {
      kind: 'invalid',
      reason: 'write an https address, because anyone on the way can read a key sent over http',
    };
  }

  const contact = parseContact(url.origin);

  // Its own reason repeats the host, which can hold a key.
  if (contact.kind === 'invalid') {
    return {
      kind: 'invalid',
      reason: 'write an address whose host is whole, such as https://garden.example/mcp',
    };
  }

  return { kind: 'parsed', url: `${contact.place.origin}${url.pathname}` };
}
