import { parseContact } from '@heynixie/kernel';
import type { ServerAddress } from '../types.ts';

export type ParsedServerAddress =
  | { readonly kind: 'parsed'; readonly address: ServerAddress }
  | { readonly kind: 'invalid'; readonly reason: string };

// A server on nixie's own machine, whose requests never leave it.
const LOOPBACK = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/u;

// The one reader of an address that the user typed. A reason never repeats a user name, a password or
// a query, which can hold a secret.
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

  if (contact.kind === 'invalid') {
    return { kind: 'invalid', reason: contact.reason };
  }

  const origin = contact.place.origin;

  return {
    kind: 'parsed',
    address: { url: `${origin}${url.pathname}`, origin, path: url.pathname },
  };
}
