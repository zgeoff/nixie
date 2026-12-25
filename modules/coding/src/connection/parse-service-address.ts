import { parseContact } from '@heynixie/kernel';

export type ParsedServiceAddress =
  | { readonly kind: 'parsed'; readonly url: string; readonly origin: string }
  | { readonly kind: 'invalid'; readonly reason: string };

// The one reader of the address that you type. It gives the address in the form that is then kept,
// shown and used. A reason never repeats a part of the address, which can hold a secret.
export function parseServiceAddress(text: string): ParsedServiceAddress {
  const url = URL.parse(text);

  if (url === null || url.protocol !== 'https:') {
    return {
      kind: 'invalid',
      reason: 'write an https address, such as https://coding.example',
    };
  }

  // An empty query or fragment leaves its mark in the address alone.
  if (url.username !== '' || url.password !== '' || /[?#]/u.test(url.href)) {
    return {
      kind: 'invalid',
      reason: 'write the address with no user name, password, query or fragment',
    };
  }

  const contact = parseContact(url.origin);

  if (contact.kind === 'invalid') {
    return {
      kind: 'invalid',
      reason: 'write an address whose host is whole, such as https://coding.example',
    };
  }

  // The page of a service can show its tools' address, which has mcp at the end.
  const path = url.pathname.replace(/\/+$/u, '').replace(/\/mcp$/u, '');

  return {
    kind: 'parsed',
    url: `${contact.place.origin}${path}`,
    origin: contact.place.origin,
  };
}
